from django.conf import settings
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response


# Públicos a propósito y sin autenticación: un Bearer caducado no debe dar 401 en un endpoint
# de estado, ni uno válido hacer que /health descargue el JWKS o cree un usuario.
@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def health(request):
    return Response({'status': 'ok'})


@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def version(request):
    return Response({'version': settings.APP_VERSION})
