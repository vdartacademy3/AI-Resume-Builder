import re

from django.contrib.auth.models import User
from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .models import Profile


class RoleAuthTests(APITestCase):
    def setUp(self):
        cache.clear()

    def signup(self, **extra):
        payload = {
            "username": "new-user",
            "email": "person@example.com",
            "password": "Str0ng-Passw0rd!",
            **extra,
        }
        return self.client.post("/api/auth/signup/", payload, format="json")

    def test_signup_defaults_to_candidate_and_returns_role(self):
        response = self.signup()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["role"], "candidate")
        self.assertEqual(User.objects.get(username="new-user").profile.role, "candidate")

    @override_settings(RECRUITER_EMAIL_DOMAINS=set())
    def test_recruiter_signup_needs_a_company_email(self):
        for personal in ("someone@gmail.com", "someone@Outlook.com", "someone@yahoo.co.in"):
            response = self.signup(role="recruiter", email=personal)
            self.assertEqual(response.status_code, 400)
            self.assertIn("official company email", response.data["error"])
        self.assertFalse(User.objects.filter(username="new-user").exists())
        # Candidates may use any address.
        self.assertEqual(self.signup(email="someone@gmail.com").status_code, 201)

    @override_settings(RECRUITER_EMAIL_DOMAINS=set())
    def test_recruiters_of_one_company_share_an_organization(self):
        first = self.signup(role="recruiter", username="asha", email="asha@vdart.com")
        self.assertEqual(first.status_code, 201)
        self.assertEqual(first.data["organization"]["domain"], "vdart.com")
        self.assertEqual(first.data["organization"]["name"], "Vdart")
        second = self.signup(role="recruiter", username="ravi", email="Ravi@VDART.com")
        self.assertEqual(second.data["organization"]["id"], first.data["organization"]["id"])
        other = self.signup(role="recruiter", username="lee", email="lee@acme.io")
        self.assertNotEqual(other.data["organization"]["id"], first.data["organization"]["id"])
        candidate = self.signup(username="cand", email="cand@vdart.com")
        self.assertIsNone(candidate.data["organization"])

    @override_settings(RECRUITER_EMAIL_DOMAINS=set())
    def test_recruiter_with_personal_email_cannot_sign_in(self):
        user = User.objects.create_user("legacy", "legacy@gmail.com", "Str0ng-Passw0rd!")
        user.profile.role = "recruiter"
        user.profile.save()
        response = self.client.post(
            "/api/auth/login/",
            {"username": "legacy", "password": "Str0ng-Passw0rd!"},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn("company email", response.data["error"])

    @override_settings(RECRUITER_EMAIL_DOMAINS=set())
    def test_recruiter_email_change_stays_in_the_organization(self):
        self.signup(role="recruiter", username="asha", email="asha@vdart.com")
        user = User.objects.get(username="asha")
        self.client.force_authenticate(user)

        def change(email):
            return self.client.put(
                "/api/auth/account/",
                {"email": email, "current_password": "Str0ng-Passw0rd!"},
                format="json",
            )

        self.assertEqual(change("asha@gmail.com").status_code, 400)
        moved = change("asha@acme.io")
        self.assertEqual(moved.status_code, 400)
        self.assertIn("vdart.com", moved.data["error"])
        self.assertEqual(change("asha.r@vdart.com").status_code, 200)

    def test_login_accepts_email_address(self):
        self.signup(email="mixed.Case@example.com")
        response = self.client.post(
            "/api/auth/login/",
            {"username": "MIXED.case@example.com", "password": "Str0ng-Passw0rd!"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["username"], "new-user")

    @override_settings(RECRUITER_EMAIL_DOMAINS={"hire.example"})
    def test_recruiter_signup_requires_an_approved_domain(self):
        rejected = self.signup(role="recruiter")
        self.assertEqual(rejected.status_code, 400)
        self.assertIn("official company email", rejected.data["error"])
        self.assertFalse(User.objects.filter(username="new-user").exists())

        accepted = self.signup(role="recruiter", email="lead@hire.example")
        self.assertEqual(accepted.status_code, 201)
        self.assertEqual(accepted.data["role"], "recruiter")

    def test_invalid_role_is_rejected(self):
        self.assertEqual(self.signup(role="superuser").status_code, 400)

    def test_login_and_me_include_role_and_staff_is_admin(self):
        User.objects.create_user("staffer", "s@example.com", "Str0ng-Passw0rd!", is_staff=True)
        login = self.client.post(
            "/api/auth/login/",
            {"username": "staffer", "password": "Str0ng-Passw0rd!"},
            format="json",
        )
        self.assertEqual(login.data["role"], "admin")
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {login.data['token']}")
        self.assertEqual(self.client.get("/api/auth/me/").data["role"], "admin")

    def test_existing_users_get_a_profile(self):
        user = User.objects.create_user("legacy")
        Profile.objects.filter(user=user).delete()
        self.client.force_authenticate(user)
        self.assertEqual(self.client.get("/api/auth/me/").data["role"], "candidate")


class PasswordResetTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user("resetter", "reset@example.com", "Old-Passw0rd!")
        Token.objects.create(user=self.user)

    @override_settings(EMAIL_DELIVERY="")
    def test_reports_when_email_is_not_configured(self):
        response = self.client.post(
            "/api/auth/password-reset/", {"email": "reset@example.com"}, format="json"
        )
        self.assertEqual(response.status_code, 503)

    @override_settings(EMAIL_DELIVERY="smtp", FRONTEND_URL="http://app.test")
    def test_full_reset_flow(self):
        response = self.client.post(
            "/api/auth/password-reset/", {"email": "RESET@example.com"}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(mail.outbox), 1)
        link = re.search(
            r"http://app\.test/reset-password\?uid=(\S+)&token=(\S+)", mail.outbox[0].body
        )
        self.assertIsNotNone(link)

        weak = self.client.post(
            "/api/auth/password-reset/confirm/",
            {"uid": link.group(1), "token": link.group(2), "password": "123"},
            format="json",
        )
        self.assertEqual(weak.status_code, 400)

        done = self.client.post(
            "/api/auth/password-reset/confirm/",
            {"uid": link.group(1), "token": link.group(2), "password": "New-Passw0rd!"},
            format="json",
        )
        self.assertEqual(done.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("New-Passw0rd!"))
        self.assertFalse(Token.objects.filter(user=self.user).exists())

        reused = self.client.post(
            "/api/auth/password-reset/confirm/",
            {"uid": link.group(1), "token": link.group(2), "password": "An0ther-Passw0rd!"},
            format="json",
        )
        self.assertEqual(reused.status_code, 400)

    @override_settings(EMAIL_DELIVERY="smtp")
    def test_unknown_email_gets_the_same_response_without_sending(self):
        response = self.client.post(
            "/api/auth/password-reset/", {"email": "nobody@example.com"}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(mail.outbox), 0)


@override_settings(RECRUITER_EMAIL_DOMAINS=set())
class AdminUserManagementTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user("admin", is_staff=True)
        self.member = User.objects.create_user("member", "member@example.com")

    def test_requires_staff(self):
        self.client.force_authenticate(self.member)
        self.assertEqual(self.client.get("/api/auth/users/").status_code, 403)

    def test_list_search_and_change_role(self):
        self.client.force_authenticate(self.admin)
        listing = self.client.get("/api/auth/users/", {"search": "memb"})
        self.assertEqual([u["username"] for u in listing.data["results"]], ["member"])

        response = self.client.patch(
            f"/api/auth/users/{self.member.pk}/", {"role": "recruiter"}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["role"], "recruiter")
        self.assertEqual(
            self.client.patch(
                f"/api/auth/users/{self.member.pk}/", {"role": "owner"}, format="json"
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.patch(
                "/api/auth/users/9999/", {"role": "recruiter"}, format="json"
            ).status_code,
            404,
        )

    def test_staff_can_delete_user(self):
        self.client.force_authenticate(self.admin)
        response = self.client.delete(f"/api/auth/users/{self.member.pk}/")
        self.assertEqual(response.status_code, 204)
        self.assertFalse(User.objects.filter(pk=self.member.pk).exists())
        self.assertEqual(self.client.delete("/api/auth/users/9999/").status_code, 404)

    def test_non_staff_cannot_delete(self):
        other = User.objects.create_user("other")
        self.client.force_authenticate(self.member)
        self.assertEqual(self.client.delete(f"/api/auth/users/{other.pk}/").status_code, 403)
        self.assertTrue(User.objects.filter(pk=other.pk).exists())

    def test_cannot_delete_self(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(f"/api/auth/users/{self.admin.pk}/").status_code, 400)
        self.assertTrue(User.objects.filter(pk=self.admin.pk).exists())

    def test_staff_cannot_delete_superuser(self):
        root = User.objects.create_superuser("root", "root@example.com", "x")
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(f"/api/auth/users/{root.pk}/").status_code, 403)
        self.assertTrue(User.objects.filter(pk=root.pk).exists())


class CorsDownloadHeaderTests(APITestCase):
    def test_content_disposition_is_exposed_to_the_browser(self):
        response = self.client.options(
            "/api/auth/me/",
            HTTP_ORIGIN="http://127.0.0.1:8080",
            HTTP_ACCESS_CONTROL_REQUEST_METHOD="GET",
        )
        self.assertEqual(response["Access-Control-Allow-Origin"], "http://127.0.0.1:8080")
        simple = self.client.get("/", HTTP_ORIGIN="http://127.0.0.1:8080")
        self.assertIn("Content-Disposition", simple["Access-Control-Expose-Headers"])

    def test_login_records_the_sign_in_time(self):
        user = User.objects.create_user("timed", "timed@example.com", "Str0ng-Passw0rd!")
        self.assertIsNone(user.last_login)
        self.client.post(
            "/api/auth/login/", {"username": "timed", "password": "Str0ng-Passw0rd!"}, format="json"
        )
        user.refresh_from_db()
        self.assertIsNotNone(user.last_login)
