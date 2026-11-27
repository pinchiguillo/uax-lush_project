from django.urls import path

from .api import AnalyticsView, DashboardView, router

urlpatterns = [
    path("dashboard", DashboardView.as_view()),
    path("reports/analytics", AnalyticsView.as_view()),
    *router.urls,
]
