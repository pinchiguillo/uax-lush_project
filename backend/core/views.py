from django.conf import settings
from django.db import DatabaseError, connection
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response


# Públicos a propósito: el healthcheck de Docker y el del balanceador no inician sesión.
@api_view(['GET'])
@permission_classes([AllowAny])
def health(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
    except DatabaseError:
        # Se cierra para no reutilizar una conexión rota en la siguiente comprobación.
        connection.close()
        # 503 para que el balanceador y Docker saquen la tarea; sin detalles del error.
        return Response({'status': 'error', 'database': 'unavailable'}, status=503)
    return Response({'status': 'ok'})


@api_view(['GET'])
@permission_classes([AllowAny])
def version(request):
    return Response({'version': settings.APP_VERSION})
