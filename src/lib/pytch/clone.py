import copy
from pytch.syscalls import _effective_sprite_instance, register_sprite_instance


def create_clone_of(original_cls_or_obj):
    """(SPRITE) Create a clone of a SPRITE class or instance

    Two variants, depending on whether the argument is a class or an
    instance.  If argument is a class, clone the original instance of
    that class.  If argument is an instance, clone that instance.
    """
    obj = _effective_sprite_instance(original_cls_or_obj, "create_clone_of")
    return create_clone_of_instance(obj)


def create_clone_of_instance(obj):
    new_obj = copy.deepcopy(obj)
    new_obj._renew_speech_id()
    return register_sprite_instance(new_obj, obj)
