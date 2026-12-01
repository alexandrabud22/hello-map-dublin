import logging

from django.conf import settings
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import exception_handler

logger = logging.getLogger(__name__)

# All API errors use this same shape so the front-end only needs to read one format.
def build_error(status_code, message, details=None):
    return {
        "error": {
            "status": status_code,
            "message": message,
            "details": details,
        }
    }

# DRF calls this function whenever a view raises an error.
def custom_exception_handler(exc, context):

    # Let DRF build the normal error response first.
    response = exception_handler(exc, context)

    # No response means the error was not expected (a bug in the code).
    if response is None:

        # Show the full Django error page while developing.
        if settings.DEBUG:
            return None

        # Save the full error in the logs but only send a simple message to the user.
        logger.exception("Unexpected API error")
        return Response(
            build_error(500, "An unexpected server error occurred."),
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    data = response.data

    # Errors with one message, such as 403 or 404.
    if isinstance(data, dict) and set(data) == {"detail"}:
        message, details = str(data["detail"]), None

    # Errors given as a list of messages.
    elif isinstance(data, list):
        message, details = " ".join(str(item) for item in data), None

    # Form or parameter errors, listed by field name.
    else:
        message, details = "Invalid input.", data

    # Replace the body with the shared error shape and keep the status code.
    response.data = build_error(response.status_code, message, details)
    return response