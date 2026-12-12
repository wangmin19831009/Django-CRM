from django.urls import path

from eduplus.oidc import CallbackView, StartView
from eduplus.webhook import WebhookView

app_name = "eduplus"
urlpatterns = [
    path("eduplus/webhook/", WebhookView.as_view(), name="webhook"),
    path("auth/eduplus/start/", StartView.as_view(), name="start"),
    path("auth/eduplus/callback/", CallbackView.as_view(), name="callback"),
]
