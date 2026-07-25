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

variable "db_pitr" {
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
