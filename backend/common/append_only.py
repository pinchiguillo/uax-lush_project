"""Base para las tablas cuyas filas no se modifican una vez escritas.

Las comprobaciones de aquí frenan al código. En PostgreSQL un trigger frena todo lo demás,
ver common/db.py.
"""
from django.db import models


class AppendOnlyError(Exception):
    pass


class AppendOnlyQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise AppendOnlyError(f"{self.model.__name__} solo admite añadir registros")

    def delete(self):
        raise AppendOnlyError(f"{self.model.__name__} solo admite añadir registros")


class AppendOnlyModel(models.Model):
    objects = AppendOnlyQuerySet.as_manager()

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise AppendOnlyError(f"{type(self).__name__} solo admite añadir registros")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise AppendOnlyError(f"{type(self).__name__} solo admite añadir registros")
