from django.urls import path

from . import api

urlpatterns = [
    path("stock/entries", api.StockEntryView.as_view(), name="stock-entry"),
]
