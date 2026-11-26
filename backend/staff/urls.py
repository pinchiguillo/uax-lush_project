from django.urls import path

from .api import CatalogView, MeView

urlpatterns = [
    path("me", MeView.as_view(), name="backoffice-me"),
    path("catalog", CatalogView.as_view(), name="backoffice-catalog"),
]
