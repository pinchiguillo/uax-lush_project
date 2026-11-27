from django.urls import path

from .api import MeView, OrganizationSettingsView, router

urlpatterns = [
    path("me", MeView.as_view(), name="me"),
    path("organization-settings", OrganizationSettingsView.as_view(), name="organization-settings"),
    *router.urls,
]
