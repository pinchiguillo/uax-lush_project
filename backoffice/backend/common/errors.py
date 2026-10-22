class DomainError(Exception):
    """A business rule was broken. The API layer turns it into a 409 response."""
