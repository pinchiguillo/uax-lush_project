"""Cliente Admin* de Cognito con boto3 simulado. La prueba real está en test_cognito_live.py."""
from unittest import mock

from botocore.exceptions import ClientError, EndpointConnectionError
from django.test import TestCase, override_settings

from accounts import cognito_admin
from accounts.authentication import ServiceUnavailable
from accounts.models import CognitoIdentity
from common.errors import Conflict
from common.testing import make_user

COGNITO = {"ISSUER": "https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_Pool", "USER_POOL_ID": "eu-west-1_Pool",
           "REGION": "eu-west-1", "ENDPOINT_URL": None}


def client_error(code):
    return ClientError({"Error": {"Code": code, "Message": f"{code} happened"}}, "AdminDisableUser")


@override_settings(COGNITO=COGNITO)
class CallTests(TestCase):
    def setUp(self):
        self.user = make_user()
        CognitoIdentity.objects.create(user=self.user, issuer="https://other.pool", sub="other-sub")
        CognitoIdentity.objects.create(user=self.user, issuer=COGNITO["ISSUER"], sub="the-sub")
        patcher = mock.patch.object(cognito_admin, "_client")
        self.boto = patcher.start().return_value
        self.addCleanup(patcher.stop)

    def test_the_call_goes_to_the_pool_with_the_sub_of_this_issuer(self):
        self.boto.admin_disable_user.return_value = {}
        cognito_admin.call("admin_disable_user", self.user)
        self.boto.admin_disable_user.assert_called_once_with(UserPoolId="eu-west-1_Pool", Username="the-sub")

    def test_a_person_without_an_identity_in_this_pool_is_a_conflict(self):
        with self.assertRaises(Conflict):
            cognito_admin.call("admin_disable_user", make_user("sin-cognito"))
        self.boto.admin_disable_user.assert_not_called()

    def test_an_unknown_user_is_a_conflict_and_an_outage_is_a_503(self):
        self.boto.admin_disable_user.side_effect = client_error("UserNotFoundException")
        with self.assertRaises(Conflict):
            cognito_admin.call("admin_disable_user", self.user)
        for error in (client_error("InternalErrorException"), EndpointConnectionError(endpoint_url="http://x")):
            with self.subTest(error=error):
                self.boto.admin_disable_user.side_effect = error
                with self.assertRaises(ServiceUnavailable):
                    cognito_admin.call("admin_disable_user", self.user)

