from flask import Blueprint

networking_bp = Blueprint("networking", __name__, url_prefix="/networking")

from . import routes
