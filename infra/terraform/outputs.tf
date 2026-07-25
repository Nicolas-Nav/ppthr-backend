output "backend_url" {
  description = "URL del backend en Cloud Run (run.app)."
  value       = google_cloud_run_v2_service.backend.uri
}

output "frontend_url" {
  description = "URL del frontend en Cloud Run (run.app)."
  value       = google_cloud_run_v2_service.frontend.uri
}

output "db_engine" {
  description = "Motor de BD activo."
  value       = var.db_engine
}

output "sql_connection_name" {
  description = "Connection name de Cloud SQL (solo si db_engine=cloudsql)."
  value       = coalesce(local.cloudsql_conn, "N/A (motor = vm)")
}

output "vm_private_ip" {
  description = "IP privada de la VM Postgres (solo si db_engine=vm)."
  value       = coalesce(local.vm_ip, "N/A (motor = cloudsql)")
}

output "artifact_registry" {
  description = "Repo Docker donde publicar las imágenes."
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.docker.repository_id}"
}

output "dns_records_hint" {
  description = "Tras crear los domain mappings, revisa los registros DNS a configurar con: gcloud beta run domain-mappings describe."
  value       = "Configura en NIC Chile los CNAME/A que indique el domain mapping para ${var.domain_frontend} y ${var.domain_backend}."
}
