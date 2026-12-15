from flask import Blueprint, g, render_template

from ..security import instructor_required
from ..instructor.content import WRITEUPS

bp = Blueprint("instructor", __name__, url_prefix="/instructor")


@bp.get("/")
@instructor_required
def index():
    return render_template("instructor.html", writeups=WRITEUPS)
