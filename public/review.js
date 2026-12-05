(async function () {
  "use strict";
  const token = location.hash.slice(1),
    status = document.getElementById("reviewStatus"),
    list = document.getElementById("reviewComparisons");
  if (!/^[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$/.test(token)) {
    status.textContent = "Invalid review link";
    return;
  }
  const base = "/api/reviews/public/" + encodeURIComponent(token);
  try {
    const response = await fetch(base, { credentials: "omit" }),
      data = await response.json();
    if (!response.ok) throw new Error(data.message);
    status.textContent =
      "Link expires " + new Date(data.expires).toLocaleString();
    for (const pair of data.comparisons) {
      const article = document.createElement("article"),
        grid = document.createElement("div");
      grid.className = "review-pair";
      for (const side of ["original", "result"]) {
        const figure = document.createElement("figure"),
          caption = document.createElement("figcaption"),
          image = document.createElement("img");
        caption.textContent = side === "original" ? "Original" : "Result";
        image.alt = caption.textContent;
        image.src = base + "/assets/" + pair[side];
        figure.append(caption, image);
        grid.append(figure);
      }
      article.append(grid);
      if (data.allowFeedback) {
        const form = document.createElement("form"),
          vote = document.createElement("select"),
          comment = document.createElement("textarea"),
          submit = document.createElement("button"),
          message = document.createElement("p");
        vote.setAttribute("aria-label", "Preferred version");
        vote.add(new Option("No preference", ""));
        vote.add(new Option("Prefer original", "original"));
        vote.add(new Option("Prefer result", "result"));
        comment.maxLength = 2000;
        comment.placeholder = "Optional feedback";
        comment.setAttribute("aria-label", "Feedback");
        submit.textContent = "Send anonymous feedback";
        message.setAttribute("role", "status");
        form.append(vote, comment, submit, message);
        form.onsubmit = async (event) => {
          event.preventDefault();
          submit.disabled = true;
          try {
            const result = await fetch(base + "/feedback", {
                method: "POST",
                credentials: "omit",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  comparisonId: pair.id,
                  vote: vote.value || null,
                  comment: comment.value,
                }),
              }),
              value = await result.json();
            message.textContent = value.message;
            if (result.ok) {
              comment.value = "";
              vote.value = "";
            }
          } catch (error) {
            message.textContent = error.message;
          } finally {
            submit.disabled = false;
          }
        };
        article.append(form);
      }
      list.append(article);
    }
  } catch (error) {
    status.textContent = error.message;
  }
})();
