import { useState, useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { KahootShell } from "./shared";
import { ANSWER_META, SCORING_BLURB, api, currentUser } from "./api";

function blankQuestion() {
  return {
    prompt: "",
    bannerImage: "",
    answers: [
      { text: "", correct: true },
      { text: "", correct: false },
      { text: "", correct: false },
      { text: "", correct: false },
    ],
  };
}

function resizeImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Choose an image file"));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      reject(new Error("Image must be under 8MB"));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that image"));
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const max = 960;
        const scale = Math.min(1, max / Math.max(image.width, image.height));
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
        if (dataUrl.length > 1500000) {
          reject(new Error("That image is still too large. Try a smaller one."));
          return;
        }
        resolve(dataUrl);
      };
      image.onerror = () => reject(new Error("Could not read that image"));
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function validate(title, questions) {
  if (!title.trim()) return "Give the quiz a title";
  if (questions.length < 1) return "Add at least one question";
  for (let i = 0; i < questions.length; i += 1) {
    const question = questions[i];
    if (!question.prompt.trim()) return `Question ${i + 1} needs a prompt`;
    if (question.answers.length < 2) {
      return `Question ${i + 1} needs at least 2 answers`;
    }
    if (question.answers.some((answer) => !answer.text.trim())) {
      return `Fill in every answer for question ${i + 1}`;
    }
    if (question.answers.filter((answer) => answer.correct).length !== 1) {
      return `Mark one correct answer for question ${i + 1}`;
    }
    const banner = question.bannerImage.trim();
    if (
      banner &&
      !banner.startsWith("data:image/") &&
      !/^https?:\/\//i.test(banner)
    ) {
      return `Question ${i + 1} banner must be an uploaded image or a link`;
    }
  }
  return "";
}

function KahootCreate() {
  const [searchParams] = useSearchParams(); 
  const id = searchParams.get("id");
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [questions, setQuestions] = useState([blankQuestion()]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingIndex, setUploadingIndex] = useState(null);

  const updateQuestion = (index, patch) => {
    setQuestions((current) =>
      current.map((question, questionIndex) =>
        questionIndex === index ? { ...question, ...patch } : question
      )
    );
  };

  const updateAnswer = (questionIndex, answerIndex, text) => {
    setQuestions((current) =>
      current.map((question, index) => {
        if (index !== questionIndex) return question;
        return {
          ...question,
          answers: question.answers.map((answer, i) =>
            i === answerIndex ? { ...answer, text } : answer
          ),
        };
      })
    );
  };

  const markCorrect = (questionIndex, answerIndex) => {
    setQuestions((current) =>
      current.map((question, index) => {
        if (index !== questionIndex) return question;
        return {
          ...question,
          answers: question.answers.map((answer, i) => ({
            ...answer,
            correct: i === answerIndex,
          })),
        };
      })
    );
  };

  const addAnswer = (questionIndex) => {
    setQuestions((current) =>
      current.map((question, index) => {
        if (index !== questionIndex || question.answers.length >= 4) return question;
        return {
          ...question,
          answers: [...question.answers, { text: "", correct: false }],
        };
      })
    );
  };

  const removeAnswer = (questionIndex, answerIndex) => {
    setQuestions((current) =>
      current.map((question, index) => {
        if (index !== questionIndex || question.answers.length <= 2) return question;
        const answers = question.answers.filter((_, i) => i !== answerIndex);
        if (!answers.some((answer) => answer.correct)) answers[0].correct = true;
        return { ...question, answers };
      })
    );
  };

  const uploadBanner = async (questionIndex, file) => {
    if (!file) return;
    setUploadingIndex(questionIndex);
    setError("");
    try {
      const bannerImage = await resizeImage(file);
      updateQuestion(questionIndex, { bannerImage });
    } catch (err) {
      setError(err.message || "Could not add that image");
    } finally {
      setUploadingIndex(null);
    }
  };

  useEffect(() => {
    if (!id) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;

    const fetchQuiz = async () => {
      setLoading(true);
      setError("");
      try {
        const data = await api(`/kahoots/${encodeURIComponent(id)}`);
        if (cancelled) return;
        setTitle(data.title || "");
        const loaded = (data.questions || []).map((question) => ({
          prompt: question.prompt || "",
          bannerImage: question.banner_image || "",
          answers: (question.answers || []).map((answer) => ({
            text: answer.text || "",
            correct: !!answer.correct,
          })),
        }));
        setQuestions(loaded.length ? loaded : [blankQuestion()]);
      } catch (err) {
        if (!cancelled) setError(err.message || "Failed to load quiz");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchQuiz();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const saveQuiz = async (andHost) => {
    const message = validate(title, questions);
    if (message) {
      setError(message);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const created = await api(id ? `/kahoots/${encodeURIComponent(id)}` : "/kahoots", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify({
          title: title.trim(),
          creator_id: currentUser().userId,
          questions: questions.map((question) => ({
            prompt: question.prompt.trim(),
            banner_image: question.bannerImage.trim() || null,
            answers: question.answers.map((answer) => ({
              text: answer.text.trim(),
              correct: answer.correct,
            })),
          })),
        }),
      });

      if (!andHost) {
        navigate("/kahoot");
        return;
      }

      try {
        const session = await api("/kahoot/sessions", {
          method: "POST",
          body: JSON.stringify({
            quiz_id: created.id,
            host_user_id: currentUser().userId,
          }),
        });
        navigate(`/kahoot/host/${session.code}`);
      } catch (err) {
        setError(
          `${err.message || "Could not start the room."} The quiz was saved — host it from the Kahoot page.`
        );
        setSaving(false);
      }
    } catch (err) {
      setError(err.message || "Could not save the quiz");
      setSaving(false);
    }
  };

  return (
    (loading ? <div>loading...</div> :     <KahootShell title={id ? "Edit quiz" : "Create quiz"}>
      <form
        className="kahoot-panel kahoot-create"
        onSubmit={(event) => {
          event.preventDefault();
          saveQuiz(true);
        }}
      >
        <div className="kahoot-create-head">
          <h1>{id ? "Edit your Kahoot" : "Build a Kahoot"}</h1>
          <Link to="/kahoot">Back</Link>
        </div>
        <p>{SCORING_BLURB} Players get 30 seconds on each question.</p>
        <label className="kahoot-field">
          <span>Quiz title</span>
          <input
            type="text"
            value={title}
            maxLength={80}
            autoFocus
            placeholder="Family trivia"
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        {questions.map((question, questionIndex) => (
          <fieldset key={questionIndex} className="kahoot-question-editor">
            <legend>Question {questionIndex + 1}</legend>
            <label className="kahoot-field">
              <span>Prompt</span>
              <textarea
                rows={2}
                maxLength={300}
                value={question.prompt}
                placeholder="What is the question?"
                onChange={(event) =>
                  updateQuestion(questionIndex, { prompt: event.target.value })
                }
              />
            </label>

            <div className="kahoot-field">
              <span>Banner image, optional</span>
              <div className="kahoot-banner-controls">
                <input
                  type="text"
                  value={
                    question.bannerImage.startsWith("data:")
                      ? ""
                      : question.bannerImage
                  }
                  placeholder={
                    question.bannerImage.startsWith("data:")
                      ? "Using uploaded image"
                      : "https://example.com/banner.jpg"
                  }
                  onChange={(event) =>
                    updateQuestion(questionIndex, {
                      bannerImage: event.target.value,
                    })
                  }
                />
                <label className="kahoot-secondary kahoot-file">
                  {uploadingIndex === questionIndex ? "Uploading…" : "Upload"}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    disabled={uploadingIndex === questionIndex}
                    onChange={(event) => {
                      const file = event.target.files && event.target.files[0];
                      uploadBanner(questionIndex, file);
                      event.target.value = "";
                    }}
                  />
                </label>
                {question.bannerImage && (
                  <button
                    type="button"
                    className="kahoot-secondary"
                    onClick={() => updateQuestion(questionIndex, { bannerImage: "" })}
                  >
                    Remove
                  </button>
                )}
              </div>
              {question.bannerImage && (
                <div className="kahoot-preview">
                  <img src={question.bannerImage} alt="Banner preview" />
                  <p>{question.prompt || "Question preview"}</p>
                </div>
              )}
            </div>

            <div className="kahoot-editor-answers">
              {question.answers.map((answer, answerIndex) => {
                const meta = ANSWER_META[answerIndex];
                return (
                  <div key={answerIndex} className="kahoot-editor-answer">
                    <span
                      className="kahoot-editor-swatch"
                      style={{ background: meta.color }}
                    />
                    <input
                      type="text"
                      maxLength={120}
                      value={answer.text}
                      placeholder={`Answer ${answerIndex + 1}`}
                      onChange={(event) =>
                        updateAnswer(questionIndex, answerIndex, event.target.value)
                      }
                    />
                    <label className="kahoot-correct">
                      <input
                        type="radio"
                        name={`correct-${questionIndex}`}
                        checked={answer.correct}
                        onChange={() => markCorrect(questionIndex, answerIndex)}
                      />
                      Correct
                    </label>
                    {question.answers.length > 2 && (
                      <button
                        type="button"
                        className="kahoot-text-button"
                        onClick={() => removeAnswer(questionIndex, answerIndex)}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="kahoot-editor-actions">
              {question.answers.length < 4 && (
                <button
                  type="button"
                  className="kahoot-secondary"
                  onClick={() => addAnswer(questionIndex)}
                >
                  Add answer
                </button>
              )}
              {questions.length > 1 && (
                <button
                  type="button"
                  className="kahoot-text-button"
                  onClick={() =>
                    setQuestions((current) =>
                      current.filter((_, index) => index !== questionIndex)
                    )
                  }
                >
                  Delete question
                </button>
              )}
            </div>
          </fieldset>
        ))}

        <button
          type="button"
          className="kahoot-secondary"
          onClick={() => setQuestions((current) => [...current, blankQuestion()])}
        >
          Add question
        </button>

        {error && <div className="kahoot-error">{error}</div>}

        <div className="kahoot-form-actions">
          <button
            type="button"
            className="kahoot-secondary"
            disabled={saving}
            onClick={() => saveQuiz(false)}
          >
            Save for later
          </button>
          <button type="submit" className="kahoot-primary" disabled={saving}>
            {saving ? "Saving…" : "Save and host"}
          </button>
        </div>
      </form>
    </KahootShell>)
  );
}

export default KahootCreate;
