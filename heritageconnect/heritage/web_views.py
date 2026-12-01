from django.contrib.auth import login
from django.contrib.auth.forms import UserCreationForm
from django.shortcuts import redirect, render

# Normal web pages (HTML). The API views are in views.py.

# Show the sign-up form and log the new user in after they register.
def register_view(request):
    if request.user.is_authenticated:
        return redirect("heritage-map")

    if request.method == "POST":
        form = UserCreationForm(request.POST)

        if form.is_valid():
            user = form.save()
            login(request, user)
            return redirect("heritage-map")
    else:
        form = UserCreationForm()

    return render(request, "registration/register.html", {"form": form})
