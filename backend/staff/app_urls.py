from django.urls import path

from .app_api import PlanView

urlpatterns = [path("plan", PlanView.as_view(), name="plan")]
