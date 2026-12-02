from django.db import DatabaseError, connection
from django.http import JsonResponse
from django.views.decorators.http import require_GET

# Readiness check used by Docker: can Django run a simple database query?
# It never returns error details or credentials.
@require_GET
def ready(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
    except DatabaseError:
        return JsonResponse({"status": "not ready"}, status=503)
    return JsonResponse({"status": "ready"})
