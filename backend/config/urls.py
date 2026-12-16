"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.1/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.urls import include, path

from common.schema import SchemaView
from core import views

# /health no está aquí: lo contesta core.middleware.HealthCheckMiddleware.
urlpatterns = [
    path('health/deep', views.health_deep, name='health-deep'),
    path('version', views.version, name='version'),
    path('api/schema', SchemaView.as_view(), name='schema'),
    path('api/', include('catalog.urls')),
    path('api/', include('warehouses.urls')),
    path('api/', include('inventory.urls')),
    path('api/', include('orders.urls')),
    path('api/', include('receiving.urls')),
    path('api/', include('transfers.urls')),
    path('api/', include('alerts.urls')),
    path('api/', include('integrations.urls')),
    path('api/', include('audit.urls')),
    path('api/', include('organizations.urls')),
    path('api/', include('reports.urls')),
    path('api/', include('staff.app_urls')),
    path('api/backoffice/', include('staff.urls')),
]
