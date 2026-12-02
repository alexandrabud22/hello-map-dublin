from .settings import *  # noqa: F401,F403

# Settings for the deployed server (compose.deploy.yaml).
# Everything else, including the secret key, database and allowed hosts,
# still comes from the environment through settings.py.

# Never show debug pages on the deployed site.
DEBUG = False
