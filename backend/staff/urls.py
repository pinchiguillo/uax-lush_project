from django.urls import path
from rest_framework.routers import SimpleRouter

from .api import CatalogView, MeView
from .audit_events import AuditEventViewSet
from .billing import DashboardView, InvoiceViewSet
from .integrations import ChannelConnectionViewSet
from .organizations import OrganizationViewSet
from .people import InvitationViewSet, LegalChangeRequestViewSet, PersonViewSet
from .support import SupportSessionViewSet

router = SimpleRouter(trailing_slash=False)
router.register("organizations", OrganizationViewSet, basename="backoffice-organization")
router.register("people", PersonViewSet, basename="backoffice-person")
router.register("invitations", InvitationViewSet, basename="backoffice-invitation")
router.register("legal-change-requests", LegalChangeRequestViewSet, basename="backoffice-legal-change")
router.register("invoices", InvoiceViewSet, basename="backoffice-invoice")
router.register("support-sessions", SupportSessionViewSet, basename="backoffice-support-session")
router.register("audit-events", AuditEventViewSet, basename="backoffice-audit-event")
router.register("channel-connections", ChannelConnectionViewSet, basename="backoffice-channel-connection")

urlpatterns = [
    path("me", MeView.as_view(), name="backoffice-me"),
    path("catalog", CatalogView.as_view(), name="backoffice-catalog"),
    path("dashboard", DashboardView.as_view(), name="backoffice-dashboard"),
    *router.urls,
]
