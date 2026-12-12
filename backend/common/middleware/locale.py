from django.middleware.locale import LocaleMiddleware
from django.utils import translation


class HeaderLocaleMiddleware(LocaleMiddleware):
    def process_request(self, request):
        request._previous_language = translation.get_language()
        # Django checks the language cookie before Accept-Language.
        cookies = request.COOKIES
        request.COOKIES = {}
        try:
            super().process_request(request)
        finally:
            request.COOKIES = cookies

    def process_response(self, request, response):
        try:
            return super().process_response(request, response)
        finally:
            if request._previous_language is None:
                translation.deactivate_all()
            else:
                translation.activate(request._previous_language)
