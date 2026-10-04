"use strict";

const {
    configure_mocha,
    import_deindented,
    assert_float_close,
    assert_renders_as,
    broadcast_and_step,
    one_frame,
    mock_mouse,
    property_set_mechanism_specs,
} = require("./pytch-testing.js");
configure_mocha();


////////////////////////////////////////////////////////////////////////////////
//
// Sprite rotation

describe("Sprite rotation", () => {
    const assert_Banana_direction = (project, msg, exp_direction) => {
        broadcast_and_step(project, msg);

        const banana = project.instance_0_by_class_name("Banana");
        const got_direction = banana.js_attr("direction");
        assert_float_close(got_direction, exp_direction, 0.0001);
    };

    const assert_Apple_position = (project, exp_x, exp_y) => {
        const apple = project.instance_0_by_class_name("Apple");
        const got_x = apple.js_attr("x_position");
        const got_y = apple.js_attr("y_position");

        assert_float_close(got_x, exp_x, 0.0001);
        assert_float_close(got_y, exp_y, 0.0001);
    };

    property_set_mechanism_specs.forEach(spec =>
        it(`can turn and point (${spec.label})`, async () => {
            // Use values in the code which exercise the behaviour of
            // clamping to [0, 2π).
            const project = await import_deindented(`

                import pytch
                class Banana(pytch.Sprite):
                    Costumes = ["yellow-banana.png"]
                    @pytch.when_I_receive("turn")
                    def turn(self):
                        self.turn_degrees(401)
                    @pytch.when_I_receive("turn-prop")
                    def turn_prop(self):
                        self.direction += 401
                    @pytch.when_I_receive("point")
                    def point(self):
                        self.point_degrees(-258)
                    @pytch.when_I_receive("point-prop")
                    def point_prop(self):
                        self.direction = -258
            `);

            const turn_msg = `turn${spec.message_suffix}`;
            const point_msg = `point${spec.message_suffix}`;

            assert_Banana_direction(project, turn_msg, 41);
            assert_Banana_direction(project, turn_msg, 82);
            assert_Banana_direction(project, point_msg, 102);
            assert_Banana_direction(project, turn_msg, 143);

            // Check all new parts of the rendering instruction:
            //     rotation, image-cx, image-cy
            assert_renders_as(
                "final",
                project,
                [["RenderImage", 0, 0, 1, "yellow-banana", 143, 40, 15]]
            );
        }));

    it("can point to the mouse", async () => {
        const project = await import_deindented(`

            import pytch
            class Banana(pytch.Sprite):
                Costumes = ["yellow-banana.png"]
                @pytch.when_I_receive("point")
                def point(self):
                    self.point_towards_mouse()
        `);

        function move_mouse_assert_direction(x, y, exp_dir) {
            mock_mouse.move(x, y);
            assert_Banana_direction(project, "point", exp_dir);
        }

        move_mouse_assert_direction(100, 0, 0);
        move_mouse_assert_direction(0, 100, 90);
        move_mouse_assert_direction(100, -100, -45);
        move_mouse_assert_direction(-100, -100, -135);
    });

    it("can point towards a sprite", async () => {
        const project = await import_deindented(`

            import pytch
            class Banana(pytch.Sprite):
                Costumes = ["yellow-banana.png"]
                @pytch.when_I_receive("init-posn")
                def init_posn(self):
                    self.go_to_xy(20, 10)
                @pytch.when_I_receive("point")
                def point(self):
                    self.point_towards(Apple)

            class Apple(pytch.Sprite):
                Costumes = ["ball.png"]
                @pytch.when_I_receive("go-TR")
                def go_TR(self):
                    self.go_to_xy(140, 130)
                @pytch.when_I_receive("go-BR")
                def go_BR(self):
                    self.go_to_xy(140, -110)
                @pytch.when_I_receive("go-C")
                def go_C(self):
                    self.go_to_xy(20, 10)
        `);

        function broadcast_assert_direction(msg, exp_dir) {
            broadcast_and_step(project, msg)
            assert_Banana_direction(project, "point", exp_dir);
        }

        broadcast_and_step(project, "init-posn")
        broadcast_assert_direction("go-TR", 45);
        broadcast_assert_direction("go-BR", -45);
        broadcast_assert_direction("go-C", 0);
    });

    it("works with move-steps", async () => {
        const project = await import_deindented(`

            import pytch
            class Apple(pytch.Sprite):
                Costumes = ["ball.png"]
                @pytch.when_I_receive("go")
                def go_round(self):
                    self.change_y(-100)
                    for _ in range(8):
                        self.move_steps(100)
                        self.direction += 45
        `);

        const root_half = 100.0 * Math.sqrt(0.5);
        const exp_posns = [
            [100, -100],
            [100 + root_half, -100 + root_half],
            [100 + root_half, root_half],
            [100, 2 * root_half],
            [0, 2 * root_half],
            [-root_half, root_half],
            [-root_half, -100 + root_half],
            [0, -100],
        ];

        broadcast_and_step(project, "go")
        for (let i = 0; i !== 8; ++i) {
            const exp_posn = exp_posns[i];
            assert_Apple_position(project, exp_posn[0], exp_posn[1]);
            one_frame(project);
        }
    });
});
