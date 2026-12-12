import hashlib
import hmac
import json
import logging
import time

from django.conf import settings
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.response import Response

from eduplus.access import EduplusEndpoint
from eduplus.events import process_event
from eduplus.payloads import WebhookPayload

logger = logging.getLogger(__name__)


def _authenticated(request, event):
    timestamp = request.headers.get("X-EduPlus-Timestamp", "")
    if not timestamp.isascii() or not timestamp.isdecimal() or len(timestamp) > 19:
        return False
    if abs(int(time.time()) - int(timestamp)) > 300:
        return False
    digest = hmac.new(
        settings.EDUPLUS_WEBHOOK_SECRET.encode(),
        f"{timestamp}.{event}.".encode() + request.body,
        hashlib.sha256,
    ).hexdigest()
    signature = request.headers.get("X-EduPlus-Signature", "")
    return hmac.compare_digest(signature.encode(), f"sha256={digest}".encode())


class WebhookView(EduplusEndpoint):
    @extend_schema(
        request=WebhookPayload,
        responses={
            200: inline_serializer(
                name="EduplusReceipt",
                fields={
                    "mock": serializers.BooleanField(required=False),
                    "outcome": serializers.CharField(required=False),
                },
            )
        },
    )
    def post(self, request):
        event = request.headers.get("X-EduPlus-Event", "")
        if not _authenticated(request, event):
            return Response(
                {"error": "Invalid webhook signature or timestamp"}, status=401
            )
        try:
            body = json.loads(request.body)
        except (ValueError, RecursionError):
            return Response({"error": "Invalid JSON"}, status=400)
        payload = WebhookPayload(data=body, context={"event": event})
        if not payload.is_valid():
            return Response({"error": "Invalid EduPlus event"}, status=422)
        if request.headers.get("X-EduPlus-Mock", "").lower() == "true":
            return Response({"mock": True})
        try:
            outcome, status = process_event(payload.validated_data)
        except Exception as exc:
            logger.error("EduPlus webhook failed: %s", type(exc).__name__)
            return Response({"error": "Could not process EduPlus event"}, status=500)
        return Response({"outcome": outcome}, status=status)
