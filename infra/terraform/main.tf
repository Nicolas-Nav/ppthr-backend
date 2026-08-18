terraform {
  required_version = ">= 1.6"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
  # El state va a un bucket GCS privado, no al disco: contiene en claro la
  # db_password y el jwt_secret. El bucket tiene versionado (permite recuperar
  # un state corrupto o borrado por error), acceso público bloqueado y está en
  # Santiago, igual que el resto de la infra.
  backend "gcs" {
    bucket = "ppthr-tfstate"
    prefix = "prod"
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

# Solo para armar la URL alternativa de Cloud Run (ver local.frontend_urls
# más abajo) — el project_id ("ppt-hr-mvp") no alcanza, se necesita el número.
data "google_project" "current" {
  project_id = var.project_id
}

locals {
  is_vm       = var.db_engine == "vm"
  is_cloudsql = var.db_engine == "cloudsql"
  subnet_cidr = "10.10.0.0/24"
}

# ── APIs necesarias ──
resource "google_project_service" "apis" {
  for_each = toset([
    "run.googleapis.com",
    "sqladmin.googleapis.com",
    "artifactregistry.googleapis.com",
    "secretmanager.googleapis.com",
    "cloudbuild.googleapis.com",
    "compute.googleapis.com",
    "vpcaccess.googleapis.com",
  ])
  service            = each.value
  disable_on_destroy = false
}

# ── Artifact Registry (imágenes Docker) ──
resource "google_artifact_registry_repository" "docker" {
  location      = var.region
  repository_id = "ppthr"
  format        = "DOCKER"
  depends_on    = [google_project_service.apis]
}

# ═════════════════════════════════════════════════════════════════════════════
# OPCIÓN A — Postgres autogestionado en una VM e2-micro  (db_engine = "vm")
#   La más barata. Tú te haces cargo de backups/parches. Cloud Run llega a la VM
#   por IP privada vía Direct VPC egress; Postgres NO queda expuesto a internet.
# ═════════════════════════════════════════════════════════════════════════════
resource "google_compute_network" "vpc" {
  count                   = local.is_vm ? 1 : 0
  name                    = "ppthr-vpc"
  auto_create_subnetworks = false
  depends_on              = [google_project_service.apis]
}

resource "google_compute_subnetwork" "subnet" {
  count                    = local.is_vm ? 1 : 0
  name                     = "ppthr-subnet"
  region                   = var.region
  network                  = google_compute_network.vpc[0].id
  ip_cidr_range            = local.subnet_cidr
  private_ip_google_access = true
}

# Postgres (5432) solo desde la subred (ahí caen Cloud Run vía Direct VPC egress
# y la propia VM). SSH solo por IAP.
resource "google_compute_firewall" "pg" {
  count     = local.is_vm ? 1 : 0
  name      = "ppthr-allow-pg"
  network   = google_compute_network.vpc[0].id
  direction = "INGRESS"
  allow {
    protocol = "tcp"
    ports    = ["5432"]
  }
  source_ranges = [local.subnet_cidr]
  target_tags   = ["postgres"]
}

resource "google_compute_firewall" "ssh_iap" {
  count     = local.is_vm ? 1 : 0
  name      = "ppthr-allow-ssh-iap"
  network   = google_compute_network.vpc[0].id
  direction = "INGRESS"
  allow {
    protocol = "tcp"
    ports    = ["22"]
  }
  source_ranges = ["35.235.240.0/20"] # rango de Identity-Aware Proxy
  target_tags   = ["postgres"]
}

resource "google_compute_instance" "pg_vm" {
  count        = local.is_vm ? 1 : 0
  name         = "ppthr-pg"
  machine_type = var.vm_machine_type
  zone         = "${var.region}-a"
  tags         = ["postgres"]

  boot_disk {
    initialize_params {
      image = "debian-cloud/debian-12"
      size  = 10
      type  = "pd-standard" # HDD, lo más barato
    }
  }

  network_interface {
    subnetwork = google_compute_subnetwork.subnet[0].id
    # IP externa efímera solo para que apt pueda instalar Postgres. El firewall
    # NO abre 5432 a internet, así que la BD sigue privada.
    access_config {}
  }

  metadata_startup_script = <<-EOT
    #!/bin/bash
    set -e
    apt-get update
    apt-get install -y postgresql
    PGVER=$(ls /etc/postgresql)
    sudo -u postgres psql -c "CREATE USER ${var.db_user} WITH PASSWORD '${var.db_password}';"
    sudo -u postgres psql -c "CREATE DATABASE ${var.db_name} OWNER ${var.db_user};"
    echo "listen_addresses='*'" >> /etc/postgresql/$PGVER/main/postgresql.conf
    echo "host ${var.db_name} ${var.db_user} ${local.subnet_cidr} md5" >> /etc/postgresql/$PGVER/main/pg_hba.conf
    systemctl restart postgresql
  EOT

  depends_on = [google_project_service.apis]
}

# ═════════════════════════════════════════════════════════════════════════════
# OPCIÓN B/C — Cloud SQL gestionado  (db_engine = "cloudsql")
#   B = mínima (db-f1-micro, HDD, PITR off) · C = robusta (SSD/PITR/HA por vars).
# ═════════════════════════════════════════════════════════════════════════════
resource "google_sql_database_instance" "pg" {
  count            = local.is_cloudsql ? 1 : 0
  name             = "ppthr-pg"
  database_version = "POSTGRES_16"
  region           = var.region
  depends_on       = [google_project_service.apis]

  # Encender y apagar la base es una decisión OPERATIVA, no de infraestructura:
  # Patricio la apaga desde la consola cuando no la está usando, para no gastar.
  # Sin esto, Terraform lo trataba como desviación y CUALQUIER apply la volvía a
  # encender —incluido uno que solo venía a tocar el dominio—, gastando plata
  # que nadie autorizó y encima de forma invisible dentro de un plan largo.
  #
  # Para prenderla o apagarla: consola de Cloud SQL, o
  #   gcloud sql instances patch ppthr-pg --activation-policy=ALWAYS|NEVER
  lifecycle {
    ignore_changes = [settings[0].activation_policy]
  }

  settings {
    # ENTERPRISE explícito: las instancias nuevas nacen ENTERPRISE_PLUS, que
    # rechaza los tiers compartidos baratos (db-f1-micro) y obliga a los
    # db-perf-optimized-*, mucho más caros de lo que necesita el MVP.
    edition           = "ENTERPRISE"
    tier              = var.db_tier
    availability_type = "ZONAL"
    disk_size         = 10
    disk_type         = var.db_disk_type
    disk_autoresize   = true

    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = var.db_pitr
      start_time                     = "07:00"
      # Solo aplica si db_pitr = true, que en el MVP es false por coste: hoy
      # solo hay respaldo diario. Cuando se active, 7 días de log permiten
      # volver a un instante concreto en vez de perder el día entero.
      transaction_log_retention_days = var.db_pitr ? 7 : null
    }
    ip_configuration {
      # SIN IP pública (H-06). El backend se conecta por socket Unix
      # (host=/cloudsql/...) desde Cloud Run, así que nunca la usaba. Tenerla
      # asignada era superficie gratis sobre el activo que guarda el 100% de
      # los datos personales: bastaba con que alguien añadiera un
      # `authorized_networks` "temporal" para depurar —el patrón de siempre—
      # para dejar la base expuesta a internet.
      #
      # OJO al desplegar: sin IP pública, redeploy.sh necesita el Cloud SQL Auth
      # Proxy con `--private-ip`, y eso exige estar dentro de la VPC. El
      # procedimiento para una migración desde fuera está en la variable.
      ipv4_enabled = var.db_ip_publica
      # Cifrado siempre. Hoy la app va por socket Unix y no lo necesita, pero
      # esto cubre al proxy de las migraciones y a cualquier cliente futuro.
      #
      # Semgrep marca esto y pide TRUSTED_CLIENT_CERTIFICATE_REQUIRED. Se deja
      # así a conciencia, no por pereza: ese modo obliga a que TODO cliente
      # presente un certificado propio, con su emisión, su reparto y su
      # caducidad. Aquí el único cliente es Cloud Run por socket Unix, donde la
      # identidad ya la da IAM —no una contraseña que se pueda robar—, así que
      # el certificado no añadiría a quién se deja entrar; solo añadiría una
      # forma de que la base deje de responder el día que caduque sin que nadie
      # lo tuviera anotado. Revisar si algún día se conecta un cliente externo.
      # nosemgrep: terraform.gcp.security.gcp-sql-database-ssl-insecure-value-postgres-mysql.gcp-sql-database-ssl-insecure-value-postgres-mysql
      ssl_mode = "ENCRYPTED_ONLY"
    }
  }
  deletion_protection = true
}

resource "google_sql_database" "db" {
  count    = local.is_cloudsql ? 1 : 0
  name     = var.db_name
  instance = google_sql_database_instance.pg[0].name
}

resource "google_sql_user" "app" {
  count    = local.is_cloudsql ? 1 : 0
  name     = var.db_user
  instance = google_sql_database_instance.pg[0].name
  password = var.db_password
}

# ── DATABASE_URL según el motor elegido ──
locals {
  # one(...[*]...) devuelve el único elemento o null si el recurso tiene count 0,
  # evitando el error de índice de la rama no usada.
  cloudsql_conn = one(google_sql_database_instance.pg[*].connection_name)
  vm_ip         = one(google_compute_instance.pg_vm[*].network_interface[0].network_ip)

  # sslmode:
  # - cloudsql → la conexión va por SOCKET UNIX (host=/cloudsql/...) dentro de
  #   la propia instancia de Cloud Run. El tráfico no toca la red, así que TLS
  #   no aporta nada acá y `disable` es lo correcto. NO copiar este valor a la
  #   otra rama.
  # - vm → sí abre TCP contra la VM de Postgres. Va `require` para no mandar
  #   credenciales y datos personales en claro por la subred (F-13).
  #
  # Rol de EJECUCIÓN separado del rol dueño (H-03). El dueño (var.db_user) crea
  # las tablas al migrar; la app corre con ppthr_app_rt, que no puede alterar ni
  # borrar `registro_auditoria` ni tocar el esquema. Mientras
  # db_runtime_password esté vacío se usa el dueño, que es el estado anterior:
  # así este cambio no rompe un despliegue hecho antes de crear el rol.
  # Procedimiento: infra/sql/rol-runtime.sql
  usa_rol_runtime = var.db_runtime_password != ""
  db_usuario      = local.usa_rol_runtime ? "ppthr_app_rt" : var.db_user
  db_clave        = local.usa_rol_runtime ? var.db_runtime_password : var.db_password

  database_url = local.is_cloudsql ? (
    "postgresql://${local.db_usuario}:${local.db_clave}@localhost/${var.db_name}?host=/cloudsql/${local.cloudsql_conn}&sslmode=disable"
    ) : (
    "postgresql://${local.db_usuario}:${local.db_clave}@${local.vm_ip}:5432/${var.db_name}?sslmode=require"
  )

  secrets = {
    DATABASE_URL   = local.database_url
    JWT_SECRET     = var.jwt_secret
    CLAUDE_API_KEY = var.claude_api_key
    SMTP_PASS      = var.smtp_pass
  }

  # Origen público del frontend, para FRONTEND_URL del backend y para hornear
  # NEXT_PUBLIC_API_URL en deploy.sh. Con dominio propio usa ese; si no, la URL
  # *.run.app que Cloud Run asigna al servicio de frontend (no hay ciclo: el
  # frontend no referencia al backend).
  frontend_url = var.domain_frontend != "" ? "https://${var.domain_frontend}" : google_cloud_run_v2_service.frontend.uri

  # Cloud Run expone cada servicio bajo DOS formatos de URL *.run.app válidos
  # a la vez (el "uri" de arriba, y este alternativo por número de proyecto) —
  # cualquiera de los dos funciona para cargar la página. Sin dominio propio,
  # CORS_ORIGIN tiene que aceptar ambos o las llamadas a la API fallan según
  # cuál haya usado quien entró.
  frontend_url_alt = "https://ppthr-frontend-${data.google_project.current.number}.${var.region}.run.app"

  # CORS_ORIGIN acepta el dominio propio Y las dos URLs *.run.app, no solo el
  # primero. Antes, poner un dominio dejaba fuera a las *.run.app de golpe, y
  # ahí está el problema: el certificado gestionado de Google tarda entre 15
  # minutos y varias horas en emitirse. En esa ventana el dominio nuevo todavía
  # no sirve y el viejo ya quedó rechazado, o sea que la aplicacion no responde
  # por NINGUNA direccion. Aceptando las tres no se pierde nada —siguen siendo
  # todas nuestras— y lo viejo sigue funcionando como red mientras el
  # certificado se emite.
  run_urls    = "${google_cloud_run_v2_service.frontend.uri},${local.frontend_url_alt}"
  cors_origin = var.domain_frontend != "" ? "${local.frontend_url},${local.run_urls}" : local.run_urls
}

# ── Secret Manager ──
resource "google_secret_manager_secret" "s" {
  for_each  = local.secrets
  secret_id = each.key
  replication {
    user_managed {
      replicas { location = var.region }
    }
  }
  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "sv" {
  for_each    = local.secrets
  secret      = google_secret_manager_secret.s[each.key].id
  secret_data = each.value
}

# ── Service accounts (mínimo privilegio) ──
resource "google_service_account" "backend" {
  account_id   = "ppthr-backend"
  display_name = "PPT HR Backend (Cloud Run)"
}

resource "google_service_account" "frontend" {
  account_id   = "ppthr-frontend"
  display_name = "PPT HR Frontend (Cloud Run)"
}

resource "google_secret_manager_secret_iam_member" "backend_access" {
  for_each  = google_secret_manager_secret.s
  secret_id = each.value.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.backend.email}"
}

# Solo el path Cloud SQL necesita el rol de cliente SQL.
resource "google_project_iam_member" "backend_sql" {
  count   = local.is_cloudsql ? 1 : 0
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.backend.email}"
}

# ── Cloud Run: backend ──
resource "google_cloud_run_v2_service" "backend" {
  name     = "ppthr-backend"
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"

  template {
    service_account                  = google_service_account.backend.email
    max_instance_request_concurrency = 80
    scaling {
      min_instance_count = 0
      max_instance_count = 4
    }

    # VM: salir a la VPC por IP privada (Direct VPC egress).
    dynamic "vpc_access" {
      for_each = local.is_vm ? [1] : []
      content {
        egress = "PRIVATE_RANGES_ONLY"
        network_interfaces {
          network    = google_compute_network.vpc[0].id
          subnetwork = google_compute_subnetwork.subnet[0].id
        }
      }
    }

    # Cloud SQL: montar el socket.
    dynamic "volumes" {
      for_each = local.is_cloudsql ? [1] : []
      content {
        name = "cloudsql"
        cloud_sql_instance {
          instances = [google_sql_database_instance.pg[0].connection_name]
        }
      }
    }

    containers {
      image = var.backend_image
      ports { container_port = 8080 }

      resources {
        limits = { cpu = "1", memory = "512Mi" }
      }

      dynamic "volume_mounts" {
        for_each = local.is_cloudsql ? [1] : []
        content {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
      }

      env {
        name  = "NODE_ENV"
        value = "production"
      }
      # Sin dominio propio configurado, ambas caen en la(s) URL *.run.app del
      # frontend: así se puede desplegar y probar de verdad antes de tener el
      # DNS listo (si quedaran vacías, el navegador bloquearía por CORS todas
      # las llamadas a la API y la app se vería rota). CORS_ORIGIN lleva las
      # dos variantes de URL que Cloud Run le asigna al mismo servicio (ver
      # local.cors_origin) para que no importe cuál use quien entra.
      env {
        name  = "CORS_ORIGIN"
        value = local.cors_origin
      }
      env {
        name  = "FRONTEND_URL"
        value = local.frontend_url
      }
      env {
        name  = "ADMIN_EMAIL"
        value = var.admin_email
      }
      env {
        name  = "SMTP_HOST"
        value = var.smtp_host
      }
      env {
        name  = "SMTP_PORT"
        value = var.smtp_port
      }
      env {
        name  = "SMTP_USER"
        value = var.smtp_user
      }
      dynamic "env" {
        for_each = local.secrets
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.s[env.key].secret_id
              version = "latest"
            }
          }
        }
      }
    }
  }

  lifecycle {
    ignore_changes = [template[0].containers[0].image, client, client_version]
  }
  depends_on = [google_project_service.apis]
}

# ── Cloud Run: frontend ──
resource "google_cloud_run_v2_service" "frontend" {
  name     = "ppthr-frontend"
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"

  template {
    service_account = google_service_account.frontend.email
    scaling {
      min_instance_count = 0
      max_instance_count = 4
    }
    containers {
      image = var.frontend_image
      ports { container_port = 8080 }
      resources {
        limits = { cpu = "1", memory = "512Mi" }
      }
      env {
        name  = "NODE_ENV"
        value = "production"
      }
    }
  }

  lifecycle {
    ignore_changes = [template[0].containers[0].image, client, client_version]
  }
  depends_on = [google_project_service.apis]
}

# ── Acceso público (la app y la API las consume el navegador) ──
resource "google_cloud_run_v2_service_iam_member" "backend_public" {
  name     = google_cloud_run_v2_service.backend.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}

resource "google_cloud_run_v2_service_iam_member" "frontend_public" {
  name     = google_cloud_run_v2_service.frontend.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# ── Mapeo de dominios (SSL gestionado gratis). Requiere DNS ya apuntando. ──
resource "google_cloud_run_domain_mapping" "backend" {
  count    = var.domain_backend != "" ? 1 : 0
  name     = var.domain_backend
  location = var.region
  metadata { namespace = var.project_id }
  spec { route_name = google_cloud_run_v2_service.backend.name }
}

resource "google_cloud_run_domain_mapping" "frontend" {
  count    = var.domain_frontend != "" ? 1 : 0
  name     = var.domain_frontend
  location = var.region
  metadata { namespace = var.project_id }
  spec { route_name = google_cloud_run_v2_service.frontend.name }
}
