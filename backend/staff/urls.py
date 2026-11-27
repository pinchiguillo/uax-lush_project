from django.urls import path
from rest_framework.routers import SimpleRouter

from .api import CatalogView, MeView
from .organizations import OrganizationViewSet

router = SimpleRouter(trailing_slash=False)
router.register("organizations", OrganizationViewSet, basename="backoffice-organization")

urlpatterns = [
    path("me", MeView.as_view(), name="backoffice-me"),
    path("catalog", CatalogView.as_view(), name="backoffice-catalog"),
    *router.urls,
]
