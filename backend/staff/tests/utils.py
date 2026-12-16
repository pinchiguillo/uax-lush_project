from django.contrib.auth.models import Group

from common.testing import make_user


def make_staff(role: str = "support", username: str | None = None, **extra):
    user = make_user(username or f"staff-{role}")
    for name, value in extra.items():
        setattr(user, name, value)
    user.save()
    user.groups.add(Group.objects.get_or_create(name=f"staff:{role}")[0])
    return user
