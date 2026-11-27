from django.http import HttpResponseNotAllowed, JsonResponse


class HealthCheckMiddleware:
    """Contesta /health antes que cualquier otro middleware.

    El ALB pide /health con la IP privada de la tarea como Host. Esa IP no está en
    ALLOWED_HOSTS (cambia con cada tarea), así que CommonMiddleware daría 400 y el ALB
    sacaría todas las tareas. Contestar aquí se salta la validación del Host solo en esta
    ruta; el resto de rutas la siguen pasando.

    Tampoco llega a la sesión, la autenticación ni la base de datos: un failover de RDS o
    un Bearer caducado no deben sacar la tarea del balanceador.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path_info != '/health':
            return self.get_response(request)
        if request.method not in ('GET', 'HEAD'):
            return HttpResponseNotAllowed(['GET', 'HEAD'])
        return JsonResponse({'status': 'ok'})
