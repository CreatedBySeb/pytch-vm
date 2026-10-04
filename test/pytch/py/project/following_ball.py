import pytch
from pytch import Sprite, Project, when_I_receive


class Ball(Sprite):
    Costumes = [('yellow-ball', 'ball.png', 8, 8)]

    @when_I_receive('ball-1')
    def position_1(self):
        self.go_to_xy(-100, -80)

    @when_I_receive('ball-2')
    def position_2(self):
        self.go_to_xy(90, 40)


class FollowingBall(Sprite):
    Costumes = [('yellow-ball', 'ball.png', 8, 8)]

    @when_I_receive("go-to-ball-cls")
    def go_to_ball_cls(self):
        self.go_to(Ball)

    @when_I_receive("go-to-ball-obj")
    def go_to_ball_obj(self):
        self.go_to(Ball.the_original())


# --cut-here-for-auto-config--

project = Project()
project.register_sprite_class(Ball)
project.register_sprite_class(FollowingBall)
