from flask import Blueprint


servertools_bp = Blueprint("servertools", __name__, url_prefix="/server-tools")

from . import routes
