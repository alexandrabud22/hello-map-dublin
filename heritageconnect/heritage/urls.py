from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .auth_views import CurrentUserView, LoginTokenView, LogoutTokenView
from .views import (
    ArtisanLocationViewSet,
    CulturalRegionViewSet,
    HeritageRouteViewSet,
    HeritageSiteViewSet,
    SavedTrailViewSet,
)

# The router creates the usual CRUD URLs for each resource.
router = DefaultRouter()
router.register("artisans", ArtisanLocationViewSet, basename="artisan")
router.register("regions", CulturalRegionViewSet, basename="region")
router.register("routes", HeritageRouteViewSet, basename="heritage-route")
router.register("heritage-sites", HeritageSiteViewSet, basename="heritage-site")
router.register("trails", SavedTrailViewSet, basename="saved-trail")

urlpatterns = [
    # Token login for the mobile app (see auth_views.py).
    path("auth/token/", LoginTokenView.as_view(), name="auth-token"),
    path("auth/logout/", LogoutTokenView.as_view(), name="auth-logout"),
    path("auth/me/", CurrentUserView.as_view(), name="auth-me"),

    path("", include(router.urls)),
]
