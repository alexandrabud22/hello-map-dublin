# Token login for the mobile (Cordova) app.
# The website keeps using the normal Django login (session cookie).
# A phone app cannot use that cookie easily, so it logs in once with a
# username and password, gets a token back, and sends it with every
# request in the header:  Authorization: Token <key>
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.authentication import TokenAuthentication
from rest_framework.authtoken.models import Token
from rest_framework.authtoken.views import ObtainAuthToken
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView


class LoginTokenView(ObtainAuthToken):
    """POST username + password -> token (and the username)."""

    # Limit login attempts so passwords cannot be guessed quickly.
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def post(self, request, *args, **kwargs):
        serializer = self.serializer_class(
            data=request.data, context={"request": request}
        )
        # A wrong password raises a 400 error in our usual error format.
        serializer.is_valid(raise_exception=True)

        user = serializer.validated_data["user"]
        token, _ = Token.objects.get_or_create(user=user)

        return Response({"token": token.key, "username": user.username})


class LogoutTokenView(APIView):
    """POST with the token -> deletes it, so it cannot be used again."""

    authentication_classes = [TokenAuthentication]
    permission_classes = [IsAuthenticated]

    # Tells Swagger there is no body and the answer is empty (204).
    @extend_schema(request=None, responses={204: None, 401: OpenApiTypes.OBJECT})
    def post(self, request):
        request.auth.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class CurrentUserView(APIView):
    """GET -> who is logged in. The app uses it to check a saved token."""

    # Token only, so a wrong or deleted token gets a clear 401 answer.
    authentication_classes = [TokenAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: OpenApiTypes.OBJECT, 401: OpenApiTypes.OBJECT})
    def get(self, request):
        return Response({"username": request.user.username})
