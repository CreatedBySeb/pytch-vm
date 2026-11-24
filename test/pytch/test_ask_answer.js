"use strict";

const {
    configure_mocha,
    assert,
    import_deindented,
    one_frame,
    broadcast_and_step,
    many_frames,
    pytch_stdout,
    assertLiveQuestionInAnswerBox,
    assertLiveQuestionPrompt,
    assertLiveQuestionInBubble,
    assertLiveQuestionBubbleAbsent,
    assertNoLiveQuestion,
    pytch_errors,
    answer_live_question,
    assert_bubble_contents,
    SpeechAssertions,
} = require("./pytch-testing.js");
configure_mocha();


////////////////////////////////////////////////////////////////////////////////
//
// Text input mechanism via "ask and wait for answer"

describe("Ask and wait for answer", () => {
    it("can ask a single question", async () => {
        const project = await import_deindented(`

            import pytch
            class Interviewer(pytch.Sprite):
                @pytch.when_I_receive("ask")
                def ask_name_and_age(self):
                    name = pytch.ask_and_wait("name?")
                    print(f"Hello {name}!")
                    age = pytch.ask_and_wait("age?")
                    print(f"Ha ha {age} is very old!")
        `);

        // Initially there should be no question being asked.
        many_frames(project, 5);
        assertNoLiveQuestion(project);

        // Question should immediately be asked; execution should be blocked in
        // the first ask/answer, meaning nothing has been printed yet.
        broadcast_and_step(project, "ask");
        assertLiveQuestionInAnswerBox(project, "name?");
        assert.equal(pytch_stdout.drain_stdout(), "");

        // If the user does nothing for a bit, the above claims should both
        // still hold.
        many_frames(project, 5);
        assertLiveQuestionInAnswerBox(project, "name?");
        assert.equal(pytch_stdout.drain_stdout(), "");

        // The proper API is to be given the info on the live question from
        // project.one_frame(), so do that here rather than using the
        // render-checking one_frame() function.
        let { maybe_live_question: live_question_0 } = project.one_frame();

        // When the user answers, that should unblock the thread.  We should see
        // the first bit of output and a new live question.
        project.accept_question_answer(live_question_0.id, "Ben");
        one_frame(project);
        assert.equal(pytch_stdout.drain_stdout(), "Hello Ben!\n");
        assertLiveQuestionInAnswerBox(project, "age?");

        // If the user does nothing for a bit, then nothing further should be
        // printed, and the live question should still be "age?"
        many_frames(project, 5);
        assertLiveQuestionInAnswerBox(project, "age?");
        assert.equal(pytch_stdout.drain_stdout(), "");

        // When we answer that question, we should see the new output,
        // and that should be the end of the questioning.
        let { maybe_live_question: live_question_1 } = project.one_frame();
        project.accept_question_answer(live_question_1.id, "47");
        one_frame(project);
        assert.equal(pytch_stdout.drain_stdout(), "Ha ha 47 is very old!\n");
        assertNoLiveQuestion(project);
    });

    it("queues near-simultaneous questions", async () => {
        const project = await import_deindented(`

            import pytch

            class Banana(pytch.Sprite):
                Costumes = []  # Invisible, so prompt is in question itself
                @pytch.when_I_receive("banana-ask")
                def ask_name(self):
                    name = self.ask_and_wait("name?")
                    print(f"Hello {name}!")

            class Pear(pytch.Sprite):
                Costumes = []
                @pytch.when_I_receive("pear-ask")
                def ask_age(self):
                    age = self.ask_and_wait("age?")
                    print(f"You are {age}")
        `);

        // Initially there should be no question being asked.
        many_frames(project, 5);
        assertNoLiveQuestion(project);

        // Launch the banana question; should be asked immediately.
        broadcast_and_step(project, "banana-ask");
        assertLiveQuestionInAnswerBox(project, "name?");

        // Launch the pear question; should be queued behind still-active banana
        // question, blocking the Pear's thread and so giving no new output.
        project.do_synthetic_broadcast("pear-ask")
        many_frames(project, 5);
        assertLiveQuestionInAnswerBox(project, "name?");
        assert.equal(pytch_stdout.drain_stdout(), "");

        // Answer the banana's question; should immediately see the output and
        // the pear's question.
        let { maybe_live_question: live_question_0 } = project.one_frame();
        project.accept_question_answer(live_question_0.id, "Ben");
        one_frame(project);
        assert.equal(pytch_stdout.drain_stdout(), "Hello Ben!\n");
        assertLiveQuestionInAnswerBox(project, "age?");

        // Answer the pear's question; should see the output and no further
        // question.
        let { maybe_live_question: live_question_1 } = project.one_frame();
        project.accept_question_answer(live_question_1.id, "47");
        one_frame(project);
        assert.equal(pytch_stdout.drain_stdout(), "You are 47\n");
        assertNoLiveQuestion(project);
    });

    [
        { tag: "float", message: "banana-ask" },
        { tag: "int", message: "pear-ask" },
        { tag: "lambda", message: "bowl-ask" },
    ].forEach(spec =>
        it(`rejects non-string questions (${spec.tag})`, async () => {
            const project = await import_deindented(`

                import pytch

                class Banana(pytch.Sprite):
                    @pytch.when_I_receive("banana-ask")
                    def ask_name(self):
                        self.ask_and_wait(3.14)

                class Pear(pytch.Sprite):
                    @pytch.when_I_receive("pear-ask")
                    def ask_name(self):
                        pytch.ask_and_wait(99)

                class FruitBowl(pytch.Stage):
                    Backdrops = ["solid-white-stage.png"]

                    @pytch.when_I_receive("bowl-ask")
                    def ask_name(self):
                        self.ask_and_wait(lambda x: 42)
            `);

            broadcast_and_step(project, spec.message);

            pytch_errors.assert_sole_error_matches(/question must be a string/);
        })
    );

    it("chooses bubble or prompt correctly", async () => {
        const project = await import_deindented(`

            import pytch

            class Banana(pytch.Sprite):
                Costumes = ["yellow-banana.png"]

                @pytch.when_I_receive("ask-hidden")
                def ask_hidden(self):
                    self.hide()
                    self.ask_and_wait("name?")

                @pytch.when_I_receive("ask-shown")
                def ask_shown(self):
                    self.show()
                    self.ask_and_wait("age?")
        `);

        const assert_speech = new SpeechAssertions(
            project,
            ["RenderImage", 0, 0, 1, "yellow-banana"]
        );

        assert_speech.is("startup", true, []);

        // Asking a question when hidden should put the prompt into the question
        // itself, so no speech bubble should happen.
        broadcast_and_step(project, "ask-hidden");
        assert_speech.is("asking-hidden", false, []);
        assertLiveQuestionInAnswerBox(project, "name?");

        let { maybe_live_question: live_question } = project.one_frame();
        project.accept_question_answer(live_question.id, "Ben");
        one_frame(project);

        // Asking a question when shown should put the prompt into a speech
        // bubble on the Sprite asking the question, with the question itself
        // referring to that bubble.
        broadcast_and_step(project, "ask-shown");
        assert_speech.is("asking-hidden", true, [["age?", 0, 15]]);
        assertLiveQuestionInBubble(project, "age?");

        // Don't bother answering the second question.
    });

    it("abandons questions on red-stop", async () => {
        const project = await import_deindented(`

            import pytch
            class Interviewer(pytch.Sprite):
                @pytch.when_I_receive("ask")
                def ask_name(self):
                    name = self.ask_and_wait("name?")
        `);

        broadcast_and_step(project, "ask");
        assertLiveQuestionInAnswerBox(project, "name?");

        project.on_red_stop_clicked();
        one_frame(project);
        assertNoLiveQuestion(project);
    });

    [
        { target: "pytch" },
        { target: "self" },
    ].forEach(spec => {
        it(`abandons questions on stop-all using ${spec.target}.stop_all()`, async () => {
            const project = await import_deindented(`

                import pytch
                class Interviewer(pytch.Sprite):
                    @pytch.when_I_receive("ask")
                    def ask_name(self):
                        name = self.ask_and_wait("name?")
                    @pytch.when_I_receive("halt")
                    def stop_everything(self):
                        ${spec.target}.stop_all()
            `);

            broadcast_and_step(project, "ask");
            assertLiveQuestionInAnswerBox(project, "name?");

            broadcast_and_step(project, "halt");
            assertNoLiveQuestion(project);
        });
    });

    describe("clears speech bubble only if still question's", () => {
        const import_project = () => import_deindented(`

            import pytch
            class Banana(pytch.Sprite):
                Costumes = ["yellow-banana.png"]

                @pytch.when_I_receive("ask-name")
                def ask_name(self):
                    self.ask_and_wait("name?")

                @pytch.when_I_receive("ask-age")
                def ask_age(self):
                    self.ask_and_wait("age?")

                @pytch.when_I_receive("talk")
                def talk(self):
                    self.say("hello")

                @pytch.when_I_receive("talk-briefly")
                def talk_briefly(self):
                    self.say_for_seconds("mumble", 0.5)

                @pytch.when_I_receive("hide")
                def hide_self(self):
                    self.hide()

                @pytch.when_I_receive("show")
                def show_self(self):
                    self.show()
        `);

        it("clears question's bubble", async () => {
            const project = await import_project();
            broadcast_and_step(project, "ask-name");
            assert_bubble_contents(project, ["name?"]);
            answer_live_question(project, "Ben");
            assert_bubble_contents(project, []);
        });

        it("clears question's bubble of hidden sprite", async () => {
            const project = await import_project();
            broadcast_and_step(project, "ask-name");
            broadcast_and_step(project, "hide");
            assert_bubble_contents(project, []);
            answer_live_question(project, "Ben");
            broadcast_and_step(project, "show");
            assert_bubble_contents(project, []);
        });

        it("leaves later say()", async () => {
            const project = await import_project();
            broadcast_and_step(project, "ask-name");
            broadcast_and_step(project, "talk");
            assert_bubble_contents(project, ["hello"]);
            answer_live_question(project, "Ben");
            assert_bubble_contents(project, ["hello"]);
        });

        it("leaves later say_for_seconds()", async () => {
            const project = await import_project();
            broadcast_and_step(project, "ask-name");
            broadcast_and_step(project, "talk-briefly");
            assert_bubble_contents(project, ["mumble"]);
            answer_live_question(project, "Ben");
            assert_bubble_contents(project, ["mumble"]);
            many_frames(project, 30);
            assert_bubble_contents(project, []);
        });

        it("survives end of earlier say_for_seconds()", async () => {
            const project = await import_project();
            broadcast_and_step(project, "talk-briefly");
            broadcast_and_step(project, "ask-name");
            assert_bubble_contents(project, ["name?"]);
            many_frames(project, 60);
            assert_bubble_contents(project, ["name?"]);
        });

        it("leaves later question", async () => {
            const project = await import_project();
            broadcast_and_step(project, "ask-name");
            broadcast_and_step(project, "ask-age");
            assert_bubble_contents(project, ["age?"]);
            answer_live_question(project, "Ben");
            assert_bubble_contents(project, ["age?"]);
            answer_live_question(project, "47");
            assert_bubble_contents(project, []);
            assertNoLiveQuestion(project);
        });
    });

    describe("accepts answer only to reported question", () => {
        const import_project = () => import_deindented(`

            import pytch
            class Banana(pytch.Sprite):
                Costumes = []

                @pytch.when_I_receive("ask-name")
                def ask_name(self):
                    name = self.ask_and_wait("name?")
                    print(f"Hello {name}!")

                @pytch.when_I_receive("ask-age")
                def ask_age(self):
                    age = self.ask_and_wait("age?")
                    print(f"You are {age}")

                @pytch.when_I_receive("ask-then-stop")
                def ask_then_stop(self):
                    self.ask_and_wait("name?")
                    pytch.stop_all()
        `);

        const ask_question = (project, message) => {
            project.do_synthetic_broadcast(message);
            const { maybe_live_question } = project.one_frame();
            return maybe_live_question;
        };

        const assert_rejects_answer = (project, id) => {
            assert.throws(
                () => project.accept_question_answer(id, "Ben"),
                (err) => {
                    assert.match(err.toString(), /most recently reported/);
                    return true;
                }
            );
        };

        it("rejects if never reported any question", async () => {
            const project = await import_project();
            assert_rejects_answer(project, 12345);
            one_frame(project);
            assert_rejects_answer(project, 12345);
        });

        it("rejects unknown id", async () => {
            const project = await import_project();
            const question = ask_question(project, "ask-name");
            assert_rejects_answer(project, question.id + 1000);
            assertLiveQuestionInAnswerBox(project, "name?");
        });

        it("rejects queued question", async () => {
            const project = await import_project();
            ask_question(project, "ask-name");
            ask_question(project, "ask-age");
            assert.strictEqual(project.unanswered_questions.length, 2);
            assert_rejects_answer(project, project.unanswered_questions[1].id);
            assertLiveQuestionInAnswerBox(project, "name?");
        });

        it("rejects second answer before next frame", async () => {
            const project = await import_project();
            const question = ask_question(project, "ask-name");
            project.accept_question_answer(question.id, "Ben");
            assert.throws(
                () => project.accept_question_answer(question.id, "Ben"),
                (err) => {
                    assert.match(err.toString(), /waiting-for-answer/);
                    return true;
                }
            );
        });

        it("rejects second answer after next frame", async () => {
            const project = await import_project();
            const question = ask_question(project, "ask-name");
            project.accept_question_answer(question.id, "Ben");
            one_frame(project);
            assert.equal(pytch_stdout.drain_stdout(), "Hello Ben!\n");
            assert_rejects_answer(project, question.id);
        });

        it("rejects non-string answer", async () => {
            const project = await import_project();
            const question = ask_question(project, "ask-name");
            assert.throws(
                () => project.accept_question_answer(question.id, 42),
                (err) => {
                    assert.match(err.toString(), /must be strings/);
                    return true;
                }
            );
        });

        it("ignores answer just after red-stop", async () => {
            const project = await import_project();
            const question = ask_question(project, "ask-name");
            project.on_red_stop_clicked();
            assert.ok(question.is_cancelled());
            project.accept_question_answer(question.id, "Ben");
            assert.ok(question.is_cancelled());
            many_frames(project, 5);
            assertNoLiveQuestion(project);
            assert.equal(pytch_stdout.drain_stdout(), "");
        });

        it("rejects answer when red-stop has been reported", async () => {
            const project = await import_project();
            const question = ask_question(project, "ask-name");
            project.on_red_stop_clicked();
            one_frame(project);
            assert_rejects_answer(project, question.id);
        });

        it("handles stop_all() in frame of answer", async () => {
            const project = await import_project();
            const question = ask_question(project, "ask-then-stop");
            project.accept_question_answer(question.id, "Ben");
            one_frame(project);
            assertNoLiveQuestion(project);
            assert_rejects_answer(project, question.id);
        });
    });

    describe("handles absent prompt", () => {
        [
            {
                label: "pytch; None",
                message: "pytch-none",
                exp_hello_bubble: true,
            },
            {
                label: "pytch; empty",
                message: "pytch-empty",
                exp_hello_bubble: true,
            },
            {
                label: "Stage; empty",
                message: "stage-empty",
                exp_hello_bubble: true,
            },
            {
                label: "Sprite; empty; hidden",
                message: "hidden-empty",
                exp_hello_bubble: false,
            },
            {
                label: "Sprite; empty; shown",
                message: "shown-empty",
                exp_hello_bubble: false,
            },
        ].forEach(spec =>
            it(spec.label, async () => {
                const project = await import_deindented(`

                    import pytch

                    class FruitBowl(pytch.Stage):
                        Backdrops = ["solid-white-stage.png"]

                        @pytch.when_I_receive("stage-empty")
                        def ask_empty(self):
                            print(self.ask_and_wait(""))

                    class Banana(pytch.Sprite):
                        Costumes = ["yellow-banana.png"]

                        @pytch.when_I_receive("talk")
                        def talk(self):
                            self.say("hello")

                        @pytch.when_I_receive("pytch-none")
                        def ask_none(self):
                            print(pytch.ask_and_wait(None))

                        @pytch.when_I_receive("pytch-empty")
                        def ask_empty(self):
                            print(pytch.ask_and_wait(""))

                        @pytch.when_I_receive("hidden-empty")
                        def ask_hidden(self):
                            self.hide()
                            print(self.ask_and_wait(""))

                        @pytch.when_I_receive("shown-empty")
                        def ask_shown(self):
                            print(self.ask_and_wait(""))
                `);

                broadcast_and_step(project, "talk");
                assert_bubble_contents(project, ["hello"]);

                broadcast_and_step(project, spec.message);
                assertLiveQuestionPrompt(project, { kind: "none" });

                // Asking with an empty prompt is like say("") if shown, and
                // a hidden sprite has no bubble.
                const exp_bubbles = spec.exp_hello_bubble ? ["hello"] : [];
                assert_bubble_contents(project, exp_bubbles);

                answer_live_question(project, "Ben");
                assert.equal(pytch_stdout.drain_stdout(), "Ben\n");
                assertNoLiveQuestion(project);
            })
        );
    });

    it("treats whitespace as prompt", async () => {
        const project = await import_deindented(`

            import pytch
            class Banana(pytch.Sprite):
                Costumes = ["yellow-banana.png"]

                @pytch.when_I_receive("ask")
                def ask(self):
                    self.ask_and_wait(" ")
        `);

        broadcast_and_step(project, "ask");
        assertLiveQuestionInBubble(project, " ");
    });

    ["Sprite", "Stage"].forEach(cls =>
        it(`rejects None as question (${cls})`, async () => {
            const project = await import_deindented(`

                import pytch

                class Banana(pytch.Sprite):
                    Costumes = ["yellow-banana.png"]

                    @pytch.when_I_receive("ask-Sprite")
                    def ask(self):
                        self.ask_and_wait(None)

                class FruitBowl(pytch.Stage):
                    Backdrops = ["solid-white-stage.png"]

                    @pytch.when_I_receive("ask-Stage")
                    def ask(self):
                        self.ask_and_wait(None)
            `);

            broadcast_and_step(project, `ask-${cls}`);
            pytch_errors.assert_sole_error_matches(/question must be a string/);
        })
    );

    describe("identifies bubble of question", () => {
        const import_project = () => import_deindented(`

            import pytch

            class Banana(pytch.Sprite):
                Costumes = ["yellow-banana.png"]

                @pytch.when_I_receive("ask-name")
                def ask_name(self):
                    self.ask_and_wait("name?")

                @pytch.when_I_receive("ask-age")
                def ask_age(self):
                    self.ask_and_wait("age?")

                @pytch.when_I_receive("talk")
                def talk(self):
                    self.say("hello")

                @pytch.when_I_receive("repeat")
                def repeat(self):
                    self.say("name?")

                @pytch.when_I_receive("hide")
                def hide_self(self):
                    self.hide()

                @pytch.when_I_receive("show")
                def show_self(self):
                    self.show()

                @pytch.when_I_receive("clone")
                def make_clone(self):
                    pytch.create_clone_of(self)

            class Pear(pytch.Sprite):
                Costumes = ["yellow-banana.png"]

                @pytch.when_I_receive("ask-via-Banana")
                def ask_via_Banana(self):
                    answer = Banana.the_original().ask_and_wait("via?")
                    print(f"Pear got {answer}")
        `);

        it("when sprite says something else", async () => {
            const project = await import_project();
            broadcast_and_step(project, "ask-name");
            assertLiveQuestionInBubble(project, "name?");
            broadcast_and_step(project, "talk");
            assert_bubble_contents(project, ["hello"]);
            assertLiveQuestionBubbleAbsent(project, "name?");
        });

        it("when sprite repeats question", async () => {
            const project = await import_project();
            broadcast_and_step(project, "ask-name");
            broadcast_and_step(project, "repeat");
            assert_bubble_contents(project, ["name?"]);
            assertLiveQuestionBubbleAbsent(project, "name?");
        });

        it("when sprite is hidden and shown", async () => {
            const project = await import_project();
            broadcast_and_step(project, "ask-name");
            broadcast_and_step(project, "hide");
            assertLiveQuestionBubbleAbsent(project, "name?");
            broadcast_and_step(project, "show");
            assertLiveQuestionInBubble(project, "name?");
        });

        it("when sprite is cloned", async () => {
            const project = await import_project();
            broadcast_and_step(project, "ask-name");
            const { prompt } = project.maybe_live_question();

            broadcast_and_step(project, "clone");
            one_frame(project);
            assert_bubble_contents(project, ["name?", "name?"]);

            const speakers = project.rendering_instructions().filter(
                i => (i.kind === "RenderSpeechBubble"
                      && i.speech_id === prompt.intended_location.speech_id)
            ).map(
                i => i.speaker_id
            );
            const original = project.actor_by_class_name("Banana").instances[0];
            assert.deepStrictEqual(speakers, [original.numeric_id]);
        });

        it("when two scripts on sprite ask", async () => {
            const project = await import_project();
            broadcast_and_step(project, "ask-name");
            broadcast_and_step(project, "ask-age");
            assert_bubble_contents(project, ["age?"]);
            assertLiveQuestionBubbleAbsent(project, "name?");
            answer_live_question(project, "Ben");
            assertLiveQuestionInBubble(project, "age?");
            answer_live_question(project, "47");
            assert_bubble_contents(project, []);
        });

        it("when asking via another sprite", async () => {
            const project = await import_project();
            broadcast_and_step(project, "ask-via-Banana");
            assertLiveQuestionInBubble(project, "via?");
            answer_live_question(project, "Ben");
            assert.equal(pytch_stdout.drain_stdout(), "Pear got Ben\n");
            assert_bubble_contents(project, []);
        });

        it("when asking via another, hidden, sprite", async () => {
            const project = await import_project();
            broadcast_and_step(project, "hide");
            broadcast_and_step(project, "ask-via-Banana");
            assertLiveQuestionInAnswerBox(project, "via?");
            assert_bubble_contents(project, []);
        });
    });

    describe("cancels questions of deleted clones", () => {
        // Broadcast "clone" to make one clone of each of Banana and Pear.
        const import_project = async () => {
            const project = await import_deindented(`

                import pytch

                class Fruit(pytch.Sprite):
                    Costumes = ["yellow-banana.png"]

                    def is_clone(self):
                        return self is not self.the_original()

                    @pytch.when_I_receive("clone")
                    def make_clone(self):
                        pytch.create_clone_of(self)

                    def ask(self, asker, question):
                        answer = asker.ask_and_wait(question)
                        print(f"{question} {answer}")

                class Banana(Fruit):
                    @pytch.when_I_receive("banana-clone-asks")
                    def clone_asks(self):
                        if self.is_clone():
                            self.ask(self, "banana?")

                    @pytch.when_I_receive("banana-clone-asks-via-pear")
                    def clone_asks_via_pear(self):
                        if self.is_clone():
                            self.ask(Pear.the_original(), "via-pear?")

                    @pytch.when_I_receive("banana-asks-via-pear-clone")
                    def asks_via_pear_clone(self):
                        if not self.is_clone():
                            self.ask(Pear.all_clones()[0], "via-pear-clone?")

                    @pytch.when_I_receive("delete-banana")
                    def delete(self):
                        self.delete_this_clone()

                class Pear(Fruit):
                    @pytch.when_I_receive("pear-asks")
                    def original_asks(self):
                        if not self.is_clone():
                            self.ask(self, "pear?")

                    @pytch.when_I_receive("pear-clone-asks")
                    def clone_asks(self):
                        if self.is_clone():
                            self.ask(self, "pear-clone?")

                    @pytch.when_I_receive("pear-talks")
                    def talk(self):
                        if not self.is_clone():
                            self.say("hello")

                    @pytch.when_I_receive("delete-pear")
                    def delete(self):
                        self.delete_this_clone()
            `);

            broadcast_and_step(project, "clone");
            many_frames(project, 2);

            ["Banana", "Pear"].forEach(name => {
                const actor = project.actor_by_class_name(name);
                assert.strictEqual(actor.instances.length, 2);
            });

            return project;
        };

        // After everything else, check that all scripts have finished.
        const assert_stdout_and_finished = (project, exp_stdout) => {
            many_frames(project, 5);
            assertNoLiveQuestion(project);
            assert_bubble_contents(project, []);
            assert.strictEqual(project.threads_info().length, 0);
            assert.equal(pytch_stdout.drain_stdout(), exp_stdout);
        };

        it("sole question", async () => {
            const project = await import_project();
            broadcast_and_step(project, "banana-clone-asks");
            assertLiveQuestionInBubble(project, "banana?");
            broadcast_and_step(project, "delete-banana");
            assertNoLiveQuestion(project);
            assert_stdout_and_finished(project, "");
        });

        it("live question, with another queued", async () => {
            const project = await import_project();
            broadcast_and_step(project, "banana-clone-asks");
            broadcast_and_step(project, "pear-asks");
            assertLiveQuestionInBubble(project, "banana?");
            assert_bubble_contents(project, ["banana?", "pear?"]);
            broadcast_and_step(project, "delete-banana");
            assertLiveQuestionInBubble(project, "pear?");
            assert_bubble_contents(project, ["pear?"]);
            answer_live_question(project, "yes");
            assert_stdout_and_finished(project, "pear? yes\n");
        });

        it("queued question", async () => {
            const project = await import_project();
            broadcast_and_step(project, "pear-asks");
            broadcast_and_step(project, "banana-clone-asks");
            assert.strictEqual(project.unanswered_questions.length, 2);
            broadcast_and_step(project, "delete-banana");
            assert.strictEqual(project.unanswered_questions.length, 1);
            assertLiveQuestionInBubble(project, "pear?");
            answer_live_question(project, "yes");
            assert_stdout_and_finished(project, "pear? yes\n");
        });

        it("next question, in frame of answer", async () => {
            const project = await import_project();
            broadcast_and_step(project, "pear-asks");
            broadcast_and_step(project, "banana-clone-asks");
            broadcast_and_step(project, "pear-clone-asks");
            assert.strictEqual(project.unanswered_questions.length, 3);

            const { maybe_live_question } = project.one_frame();
            project.accept_question_answer(maybe_live_question.id, "yes");
            broadcast_and_step(project, "delete-banana");
            assertLiveQuestionInBubble(project, "pear-clone?");
            answer_live_question(project, "no");
            assert_stdout_and_finished(project, "pear? yes\npear-clone? no\n");
        });

        it("not if answered in same frame", async () => {
            const project = await import_project();
            broadcast_and_step(project, "banana-clone-asks");
            const { maybe_live_question } = project.one_frame();
            project.accept_question_answer(maybe_live_question.id, "yes");
            broadcast_and_step(project, "delete-banana");
            assert_stdout_and_finished(project, "banana? yes\n");
        });

        it("and then rejects answer", async () => {
            const project = await import_project();
            broadcast_and_step(project, "banana-clone-asks");
            const { maybe_live_question: question } = project.one_frame();
            broadcast_and_step(project, "pear-asks");
            broadcast_and_step(project, "delete-banana");

            const answer_question = () =>
                project.accept_question_answer(question.id, "yes");
            const error_matches = (err) => {
                assert.match(err.toString(), /most recently reported/);
                return true;
            };

            // Once with a different question live, and once with none.
            assert.throws(answer_question, error_matches);
            answer_live_question(project, "yes");
            assert.throws(answer_question, error_matches);

            assert_stdout_and_finished(project, "pear? yes\n");
        });

        it("not if bubble's clone deleted", async () => {
            const project = await import_project();
            broadcast_and_step(project, "banana-asks-via-pear-clone");
            assertLiveQuestionInBubble(project, "via-pear-clone?");
            broadcast_and_step(project, "delete-pear");
            assertLiveQuestionBubbleAbsent(project, "via-pear-clone?");
            answer_live_question(project, "yes");
            assert_stdout_and_finished(project, "via-pear-clone? yes\n");
        });

        it("and clears bubble on other sprite", async () => {
            const project = await import_project();
            broadcast_and_step(project, "banana-clone-asks-via-pear");
            assertLiveQuestionInBubble(project, "via-pear?");
            broadcast_and_step(project, "delete-banana");
            assert_bubble_contents(project, []);
            assert_stdout_and_finished(project, "");
        });

        it("but leaves later bubble on other sprite", async () => {
            const project = await import_project();
            broadcast_and_step(project, "banana-clone-asks-via-pear");
            broadcast_and_step(project, "pear-talks");
            assert_bubble_contents(project, ["hello"]);
            broadcast_and_step(project, "delete-banana");
            many_frames(project, 5);
            assertNoLiveQuestion(project);
            assert_bubble_contents(project, ["hello"]);
        });
    });
});
