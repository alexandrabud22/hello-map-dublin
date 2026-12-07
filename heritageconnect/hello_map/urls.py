from django.contrib import admin
from django.contrib.auth import views as auth_views
from django.urls import include, path
from django.views.generic import RedirectView, TemplateView

from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from heritage.web_views import register_view

from .health import ready

# Send the home page to the map and keep API and account URLs here.
urlpatterns = [

    # Used by the Docker health checks.
    path("health/ready/", ready, name="ready"),

    path(
        "",
        RedirectView.as_view(pattern_name="heritage-map", permanent=False),
        name="home",
    ),

    path(
        "heritage/",
        TemplateView.as_view(template_name="heritage_map.html"),
        name="heritage-map",
    ),

    # Craft trail page. The chosen makers are in the link
    # (/heritage/trail/?stops=3,7,12), so a refresh keeps the trail.
    path(
        "heritage/trail/",
        TemplateView.as_view(template_name="craft_trail.html"),
        name="craft-trail",
    ),

    path("api/v1/", include("heritage.urls")),

    # PWA files. They are Django templates (not static files) so they are
    # served from the site root: a service worker only controls pages at or
    # below its own URL, and /sw.js covers the whole site.
    path(
        "manifest.webmanifest",
        TemplateView.as_view(
            template_name="pwa/manifest.webmanifest",
            content_type="application/manifest+json",
        ),
        name="pwa-manifest",
    ),
    path(
        "sw.js",
        TemplateView.as_view(
            template_name="pwa/sw.js",
            content_type="application/javascript",
        ),
        name="pwa-service-worker",
    ),

    # Swagger uses this schema to show the API documentation.
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path(
        "api/docs/",
        SpectacularSwaggerView.as_view(url_name="schema"),
        name="swagger-ui",
    ),

    path(
        "accounts/login/",
        auth_views.LoginView.as_view(template_name="registration/login.html"),
        name="login",
    ),
    path("accounts/logout/", auth_views.LogoutView.as_view(), name="logout"),
    path("accounts/register/", register_view, name="register"),

    path("admin/", admin.site.urls),
]
