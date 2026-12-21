from django.contrib.auth.views import LogoutView
from django.urls import path
from django.views.generic import RedirectView

from library import views

urlpatterns = [
    path("", RedirectView.as_view(url="/movies/")),
    path("login/", views.Login.as_view(), name="login"),
    path("logout/", LogoutView.as_view(), name="logout"),
    path("password/", views.Password.as_view(), name="password"),
    path("item/<int:pk>/", views.detail, name="detail"),
    path("item/<int:pk>/edit/", views.editor, name="edit"),
    path("item/<int:pk>/delete/", views.delete, name="delete"),
    path("item/<int:pk>/convert/", views.convert, name="convert"),
    path("item/<int:pk>/bookmarks/", views.bookmarks, name="bookmarks"),
    path("item/<int:pk>/progress/", views.save_progress, name="progress"),
    path("item/<int:pk>/page/<int:number>/", views.page_image, name="pdf"),
    path("item/<int:pk>/file/<str:part>/", views.media, name="media"),
    path("<str:kind>/add/", views.editor, name="add"),
    path("<str:kind>/", views.catalog, name="catalog"),
]
