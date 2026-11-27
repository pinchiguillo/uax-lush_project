"""URLconf solo para tests: viewsets mínimos sobre los modelos que cubren cada forma de ámbito."""
from django.urls import include, path
from rest_framework.routers import SimpleRouter
from rest_framework.views import APIView

from common.api import OrgReadOnlyViewSet, OrgViewSet
from common.errors import DomainError
from warehouses.api import WarehouseSerializer, ZoneSerializer
from warehouses.models import Warehouse, Zone


class WarehouseViewSet(OrgViewSet):
    queryset = Warehouse.objects.order_by("code")
    serializer_class = WarehouseSerializer
    write_role = "MANAGER"


class ZoneViewSet(OrgViewSet):
    queryset = Zone.objects.order_by("id")
    serializer_class = ZoneSerializer
    write_role = "OPERATOR"


class ReadOnlyZoneViewSet(OrgReadOnlyViewSet):
    queryset = Zone.objects.order_by("id")
    serializer_class = ZoneSerializer


class Boom(APIView):
    def get(self, request):
        raise DomainError("no se puede")


router = SimpleRouter(trailing_slash=False)
router.register("warehouses", WarehouseViewSet, basename="t-warehouse")
router.register("zones", ZoneViewSet, basename="t-zone")
router.register("ro-zones", ReadOnlyZoneViewSet, basename="t-rozone")

urlpatterns = [path("api/", include(router.urls)), path("api/boom", Boom.as_view())]
