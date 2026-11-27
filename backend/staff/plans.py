"""Catálogo de la plataforma. Constantes y no tabla: nada en el backoffice los edita."""
from django.db import models


class Plan(models.TextChoices):
    BASIC = "BASIC"
    PROFESSIONAL = "PROFESSIONAL"
    ENTERPRISE = "ENTERPRISE"


# Límites y precio mensual (€) de cada plan.
PLANS = {
    Plan.BASIC: {"warehouses": 1, "people": 5, "price": 49},
    Plan.PROFESSIONAL: {"warehouses": 3, "people": 10, "price": 149},
    Plan.ENTERPRISE: {"warehouses": 10, "people": 50, "price": 449},
}

PROVINCES = (
    "A Coruña", "Álava", "Albacete", "Alicante", "Almería", "Asturias", "Ávila",
    "Badajoz", "Barcelona", "Bizkaia", "Burgos", "Cáceres", "Cádiz", "Cantabria",
    "Castellón", "Ceuta", "Ciudad Real", "Córdoba", "Cuenca", "Gipuzkoa", "Girona",
    "Granada", "Guadalajara", "Huelva", "Huesca", "Illes Balears", "Jaén", "La Rioja",
    "Las Palmas", "León", "Lleida", "Lugo", "Madrid", "Málaga", "Melilla", "Murcia",
    "Navarra", "Ourense", "Palencia", "Pontevedra", "Salamanca",
    "Santa Cruz de Tenerife", "Segovia", "Sevilla", "Soria", "Tarragona", "Teruel",
    "Toledo", "Valencia", "Valladolid", "Zamora", "Zaragoza",
)

TRIAL_DAYS = 14
OWNER_TRANSFER_DAYS = 7
SUPPORT_MINUTES = (15, 30, 60)
