from django.urls import path

from .api import DashboardView, router

urlpatterns = [path("dashboard", DashboardView.as_view()), *router.urls]
