from django.urls import path
from rest_framework.routers import SimpleRouter

from .api import CatalogView, MeView
from .organizations import OrganizationViewSet
from .people import InvitationViewSet, LegalChangeRequestViewSet, PersonViewSet

router = SimpleRouter(trailing_slash=False)
router.register("organizations", OrganizationViewSet, basename="backoffice-organization")
router.register("people", PersonViewSet, basename="backoffice-person")
router.register("invitations", InvitationViewSet, basename="backoffice-invitation")
router.register("legal-change-requests", LegalChangeRequestViewSet, basename="backoffice-legal-change")

urlpatterns = [
    path("me", MeView.as_view(), name="backoffice-me"),
    path("catalog", CatalogView.as_view(), name="backoffice-catalog"),
    *router.urls,
]
