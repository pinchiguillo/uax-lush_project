from django.core.management.base import BaseCommand

from integrations.publisher import publish_pending


class Command(BaseCommand):
    help = "Sends the pending outbox rows to the connected platforms."

    def add_arguments(self, parser):
        parser.add_argument("--limit", type=int, default=100)

    def handle(self, *args, **options):
        result = publish_pending(limit=options["limit"])
        self.stdout.write(f"sent={result['sent']} failed={result['failed']}")
