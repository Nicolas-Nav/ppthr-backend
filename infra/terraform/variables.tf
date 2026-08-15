variable "project_id" {
  description = "ID del proyecto GCP (ej: ppthr-prod)."
  type        = string
}

variable "region" {
  description = "Región. Santiago de Chile por residencia de datos (Ley 21.719)."
  type        = string
  default     = "southamerica-west1"
}

# Motor de BD: "vm" = Postgres autogestionado en una e2-micro (MÁS BARATO, MVP);
# "cloudsql" = Cloud SQL gestionado. Ver las 3 versiones de precio en DEPLOY.md.
variable "db_engine" {
  description = "\"vm\" (e2-micro autogestionada) o \"cloudsql\" (gestionado)."
  type        = string
  default     = "vm"
  validation {
    condition     = contains(["vm", "cloudsql"], var.db_engine)
    error_message = "db_engine debe ser \"vm\" o \"cloudsql\"."
  }
}

# ── Opción VM (db_engine = "vm") ──
variable "vm_machine_type" {
  description = "Tipo de máquina para la VM de Postgres."
  type        = string
  default     = "e2-micro"
}

# ── Opción Cloud SQL (db_engine = "cloudsql") ──
variable "db_tier" {
  description = "Tier de Cloud SQL. db-f1-micro (shared) es el más barato; db-g1-small si crece."
  type        = string
  default     = "db-f1-micro"
}

variable "db_disk_type" {
  description = "PD_HDD (más barato, MVP) o PD_SSD (más rápido)."
  type        = string
  default     = "PD_HDD"
}

variable "db_runtime_password" {
  # Clave del rol de EJECUCIÓN (`ppthr_app_rt`, ver infra/sql/rol-runtime.sql).
  #
  # Vacío = la app sigue conectándose con el rol dueño, como hasta ahora. Es el
  # default a propósito: el rol hay que crearlo primero en la base, y un
  # `terraform apply` que apuntara a un rol inexistente dejaría el servicio sin
  # poder conectarse.
  #
  # Orden correcto para activarlo:
  #   1. psql ... -f infra/sql/rol-runtime.sql   (con el rol dueño)
  #   2. poner la clave acá y `terraform apply`
  description = "Clave del rol de ejecución restringido. Vacío = usar el rol dueño."
  type        = string
  sensitive   = true
  default     = ""
}

variable "db_ip_publica" {
  # Por defecto SIN IP pública (H-06): el backend se conecta por socket Unix
  # desde Cloud Run y nunca la usó, así que tenerla asignada era superficie
  # gratis sobre el activo que guarda todos los datos personales. Bastaba con
  # que alguien añadiera un `authorized_networks` "temporal" para depurar
  # —el patrón de siempre— para dejar la base expuesta a internet.
  #
  # Es una variable y no un valor fijo porque tiene una consecuencia operativa
  # real: `redeploy.sh` corre las migraciones por el Cloud SQL Auth Proxy desde
  # la máquina de quien despliega, y con IP privada eso exige estar dentro de la
  # VPC (Cloud Shell, una VM, o un túnel IAP). Desde un portátil no funciona.
  #
  # Para migrar desde fuera: poner true, `terraform apply`, migrar y devolverlo
  # a false. Es más trabajo que dejarla encendida, y esa es la idea: encendida
  # "por si acaso" se queda encendida para siempre.
  #
  # ⚠️ 15-08-2026: ponerlo en false NO funciona hoy. Google responde:
  #   "At least one of Public IP or Private IP or PSC connectivity must be
  #    enabled."
  # La instancia solo tiene IP pública: no hay IP privada ni PSC. Para quitarla
  # hay que crear antes una VPC con private services access y su peering — y la
  # rama de Terraform que crea VPC solo existe para db_engine = "vm".
  #
  # Exposición real mientras tanto: ninguna. La instancia no tiene
  # authorized_networks, así que Cloud SQL rechaza toda conexión desde internet,
  # y ssl_mode = ENCRYPTED_ONLY ya está aplicado. Conviene hacer la VPC junto
  # con el Load Balancer (H-16), que necesita red igualmente.
  description = "IP pública en Cloud SQL. false exige tener IP privada o PSC."
  type        = bool
  default     = false
}

variable "db_pitr" {
  # APAGADO en el MVP por decisión de coste (14-08-2026), aunque el análisis de
  # seguridad lo recomendaba (H-06). Consecuencia asumida a sabiendas: solo hay
  # un respaldo diario, así que un borrado accidental o un ransomware cuestan
  # hasta 24 horas de datos de clientes; no se puede volver a un instante
  # concreto.
  #
  # Revisar cuando haya clientes de pago con datos que no se puedan reconstruir:
  # es cambiar esto a true y aplicar, sin migración ni tiempo de caída.
  description = "Point-in-time recovery. false = más barato (solo backup diario)."
  type        = bool
  default     = false
}

variable "db_name" {
  description = "Nombre de la base de datos."
  type        = string
  default     = "ppthr"
}

variable "db_user" {
  description = "Usuario de la base de datos."
  type        = string
  default     = "ppthr_app"
}

# ── Secretos (NO commitear: van en terraform.tfvars, que está en .gitignore) ──
variable "db_password" {
  description = "Contraseña del usuario de la base de datos."
  type        = string
  sensitive   = true
}

variable "jwt_secret" {
  description = "Secreto para firmar los JWT."
  type        = string
  sensitive   = true
}

variable "claude_api_key" {
  description = "API key de Anthropic (Claude)."
  type        = string
  sensitive   = true
  default     = ""
}

variable "smtp_host" {
  type    = string
  default = "smtp.gmail.com"
}

variable "smtp_port" {
  type    = string
  default = "587"
}

variable "smtp_user" {
  description = "Usuario SMTP (ej: contacto@ppthr.cl)."
  type        = string
  default     = ""
}

variable "smtp_pass" {
  description = "Contraseña/app-password SMTP."
  type        = string
  sensitive   = true
  default     = ""
}

variable "admin_email" {
  description = "Correo que recibe avisos del sistema."
  type        = string
  default     = "contacto@ppthr.cl"
}

# ── Dominios (deben apuntar por DNS a Cloud Run; ver DEPLOY.md) ──
variable "domain_frontend" {
  description = "Dominio del frontend (ej: app.ppthr.cl). Vacío = sin mapeo."
  type        = string
  default     = ""
}

variable "domain_backend" {
  description = "Dominio del backend/API (ej: api.ppthr.cl). Vacío = sin mapeo."
  type        = string
  default     = ""
}

# ── Imágenes (las publica deploy.sh; placeholder para el primer apply) ──
variable "backend_image" {
  type    = string
  default = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "frontend_image" {
  type    = string
  default = "us-docker.pkg.dev/cloudrun/container/hello"
}
