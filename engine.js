const output = document.getElementById("output");
const optionLetters = ["A", "B", "C", "D"];
let currentExam = null;
let bankCache = null;

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function shuffle(items) {
    const copy = [...items];
    for (let index = copy.length - 1; index > 0; index--) {
        const randomIndex = Math.floor(Math.random() * (index + 1));
        [copy[index], copy[randomIndex]] = [copy[randomIndex], copy[index]];
    }
    return copy;
}

function sample(items, count) {
    return shuffle(items).slice(0, count);
}

function prepareMcq(question) {
    const correctText = question.options[question.answer || 0];
    const shuffledOptions = shuffle(question.options);
    return {
        ...question,
        options: shuffledOptions,
        answer: shuffledOptions.indexOf(correctText),
        type: "mcq",
    };
}

function prepareWritten(question) {
    return {
        ...question,
        type: "written",
    };
}

async function loadBanks() {
    if (bankCache) return bankCache;

    const timestamp = Date.now();
    const [readingBank, grammarBank] = await Promise.all([
        fetch(`data/reading_bank.json?v=${timestamp}`).then((res) => {
            if (!res.ok) throw new Error("Không đọc được data/reading_bank.json");
            return res.json();
        }),
        fetch(`data/grammar_bank.json?v=${timestamp}`).then((res) => {
            if (!res.ok) throw new Error("Không đọc được data/grammar_bank.json");
            return res.json();
        }),
    ]);

    bankCache = { readingBank, grammarCategories: grammarBank.categories || [] };
    return bankCache;
}

function getReadingTopics(readingBank) {
    const byNumber = new Map();
    for (const item of readingBank) {
        if (!byNumber.has(item.topicNumber)) {
            byNumber.set(item.topicNumber, item.topic || `Topic ${item.topicNumber}`);
        }
    }
    return [...byNumber.entries()]
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([value, label]) => ({ value, label }));
}

function renderFilters(readingBank, grammarCategories) {
    const readingBox = document.getElementById("readingTopicFilters");
    const grammarBox = document.getElementById("grammarCategoryFilters");
    if (!readingBox || !grammarBox || readingBox.children.length || grammarBox.children.length) return;

    readingBox.innerHTML = getReadingTopics(readingBank).map((topic) => `
        <label><input type="checkbox" name="readingTopic" value="${escapeHtml(topic.value)}" checked> ${escapeHtml(topic.label)}</label>
    `).join("");

    grammarBox.innerHTML = grammarCategories.map((category) => `
        <label><input type="checkbox" name="grammarCategory" value="${escapeHtml(category.id)}" checked> ${escapeHtml(category.name)}</label>
    `).join("");
}

function setChecks(name, checked) {
    document.querySelectorAll(`input[name="${name}"]`).forEach((box) => {
        box.checked = checked;
    });
}

function checkedValues(name) {
    return [...document.querySelectorAll(`input[name="${name}"]:checked`)].map((box) => box.value);
}

function distributeGrammarQuestions(categories, totalCount) {
    const buckets = categories.map((category) => ({
        category,
        questions: shuffle(category.questions || []),
    }));
    const selected = [];

    while (selected.length < totalCount) {
        const activeBuckets = shuffle(buckets.filter((bucket) => bucket.questions.length > 0));
        if (!activeBuckets.length) {
            throw new Error(`Các điểm grammar đã chọn không đủ ${totalCount} câu.`);
        }

        for (const bucket of activeBuckets) {
            if (selected.length >= totalCount) break;
            const source = bucket.questions.pop();
            const prepared = bucket.category.type === "mcq" ? prepareMcq(source) : prepareWritten(source);
            selected.push({
                ...prepared,
                categoryId: bucket.category.id,
                categoryName: bucket.category.name,
            });
        }
    }

    return shuffle(selected);
}

async function initializeFilters() {
    try {
        const { readingBank, grammarCategories } = await loadBanks();
        renderFilters(readingBank, grammarCategories);
    } catch (error) {
        output.innerHTML = `<div class="empty-state" style="color:#b91c1c;">Lỗi nạp dữ liệu: ${escapeHtml(error.message)}</div>`;
    }
}

async function buildExam() {
    const examCode = document.getElementById("examCode").value.trim() || "101";
    const fontSize = document.getElementById("fontSize").value;
    document.documentElement.style.setProperty("--print-font-size", fontSize);
    output.innerHTML = '<div class="empty-state">Đang tạo đề...</div>';

    try {
        const { readingBank, grammarCategories } = await loadBanks();
        renderFilters(readingBank, grammarCategories);

        if (!readingBank.length) throw new Error("Ngân hàng reading đang trống.");
        if (grammarCategories.length !== 18) throw new Error(`Cần 18 nhóm grammar, hiện có ${grammarCategories.length}.`);

        const selectedTopics = checkedValues("readingTopic");
        const selectedGrammarIds = checkedValues("grammarCategory");
        if (!selectedTopics.length) throw new Error("Vui lòng chọn ít nhất 1 chủ đề Reading.");
        if (!selectedGrammarIds.length) throw new Error("Vui lòng chọn ít nhất 1 điểm Grammar.");

        const readingPool = readingBank.filter((item) => selectedTopics.includes(item.topicNumber));
        const grammarPool = grammarCategories.filter((category) => selectedGrammarIds.includes(category.id));
        if (!readingPool.length) throw new Error("Không có bài reading nào trong các chủ đề đã chọn.");

        const reading = sample(readingPool, 1)[0];
        const readingQuestions = reading.questions.map(prepareMcq);
        const grammarQuestions = distributeGrammarQuestions(grammarPool, 36);

        const flatQuestions = [
            ...readingQuestions.map((question) => ({ ...question, section: "reading" })),
            ...grammarQuestions.map((question) => ({ ...question, section: question.categoryName })),
        ];

        currentExam = {
            examCode,
            reading,
            readingQuestions,
            grammarQuestions,
            flatQuestions,
            selectedTopics,
            selectedGrammarIds,
        };

        renderExam(currentExam);
    } catch (error) {
        output.innerHTML = `<div class="empty-state" style="color:#b91c1c;">Lỗi tạo đề: ${escapeHtml(error.message)}</div>`;
    }
}

function createPage(examCode, pageNumber, isFirstPage = false) {
    const page = document.createElement("section");
    page.className = "a4-page";
    page.innerHTML = isFirstPage ? `
        <div class="exam-header">
            <div>SỞ GIÁO DỤC VÀ ĐÀO TẠO<br><strong>ĐỀ THAM KHẢO</strong></div>
            <div style="text-align:right;"><strong>KỲ THI TUYỂN SINH VÀO LỚP 10 THPT</strong><br>Môn: Tiếng Anh</div>
        </div>
        <div class="exam-title">ĐỀ KIỂM TRA TIẾNG ANH 10 - MÃ ĐỀ ${escapeHtml(examCode)}</div>
        <div class="candidate-line">
            <span>Họ và tên: ........................................................</span>
            <span>Lớp: ....................</span>
        </div>
        <div class="exam-content"></div>
        <div class="page-num">Trang ${pageNumber}</div>
    ` : `
        <div class="exam-header" style="display:block; border-bottom:1px solid #ccc; padding-bottom:5px;">
            <strong>Mã đề ${escapeHtml(examCode)} - Tiếp theo</strong>
        </div>
        <div class="exam-content"></div>
        <div class="page-num">Trang ${pageNumber}</div>
    `;
    return page;
}

function renderExam(exam) {
    const elements = buildElements(exam);
    output.innerHTML = "";

    let pageNumber = 1;
    let page = createPage(exam.examCode, pageNumber, true);
    output.appendChild(page);
    let content = page.querySelector(".exam-content");
    content.classList.add("two-column");
    const maxContentHeight = 925;

    for (const element of elements) {
        const wrapper = document.createElement("div");
        wrapper.innerHTML = renderElement(element);
        content.appendChild(wrapper);

        if (content.scrollHeight > maxContentHeight && content.children.length > 1) {
            content.removeChild(wrapper);
            pageNumber += 1;
            page = createPage(exam.examCode, pageNumber);
            output.appendChild(page);
            content = page.querySelector(".exam-content");
            content.classList.add("two-column");
            content.appendChild(wrapper);
        }
    }

    const examPageCount = pageNumber;
    pageNumber += 1;
    const answerPage = createPage(exam.examCode, pageNumber);
    answerPage.classList.add("answer-page");
    answerPage.querySelector(".exam-header").innerHTML = `<div style="text-align:center; font-weight:700;">ĐÁP ÁN MÃ ĐỀ ${escapeHtml(exam.examCode)}</div>`;
    answerPage.querySelector(".exam-content").innerHTML = renderAnswerKey(exam.flatQuestions);
    output.appendChild(answerPage);

    document.querySelectorAll(".a4-page:not(.answer-page) .page-num").forEach((node, index) => {
        node.textContent = `Trang ${index + 1} / ${examPageCount}`;
    });
    answerPage.querySelector(".page-num").textContent = "Đáp án";
}

function buildElements(exam) {
    const elements = [];
    let questionNumber = 1;

    elements.push({ type: "section-main", text: "PHẦN 1. ĐỌC HIỂU" });
    elements.push({
        type: "section-part",
        text: "Read the following passage and mark the letter A, B, C or D to indicate the correct answer.",
    });
    elements.push({ type: "passage", text: exam.reading.passage, html: exam.reading.passageHtml });
    for (const question of exam.readingQuestions) {
        elements.push({ type: "question", question, number: questionNumber++ });
    }

    elements.push({ type: "section-main", text: "PHẦN 2. GRAMMAR" });
    elements.push({
        type: "section-part",
        text: "Choose the best answer for multiple-choice questions. Complete the word-form questions with the correct form.",
    });

    for (const question of exam.grammarQuestions) {
        elements.push({ type: "question", question, number: questionNumber++ });
    }

    elements.push({ type: "end-marker" });
    return elements;
}

function renderElement(element) {
    if (element.type === "section-main") {
        return `<div class="section-main full-width">${escapeHtml(element.text)}</div>`;
    }
    if (element.type === "section-part") {
        return `<div class="section-part full-width"><span class="instruction">${escapeHtml(element.text)}</span></div>`;
    }
    if (element.type === "passage") {
        const passageHtml = element.html || escapeHtml(element.text).replace(/\n/g, "<br>");
        return `<div class="passage full-width">${passageHtml}</div>`;
    }
    if (element.type === "end-marker") {
        return '<div class="section-main full-width">--- HẾT ---</div>';
    }
    if (element.type === "question") {
        return renderQuestion(element.question, element.number);
    }
    return "";
}

function renderQuestion(question, number) {
    const safeQuestion = escapeHtml(question.question);
    if (question.type === "written") {
        return `
            <div class="question" data-category="${escapeHtml(question.categoryId || "")}">
                <strong>Question ${number}:</strong> ${safeQuestion}
                <div class="answer-line">Answer: ........................................................................................................</div>
            </div>
        `;
    }

    const longOption = question.options.some((option) => String(option).length > 42);
    const optionClass = longOption ? "options one-col" : "options";
    const optionsHtml = question.options.map((option, index) => `
        <div><span class="option-label">${optionLetters[index]}.</span> ${escapeHtml(option)}</div>
    `).join("");

    return `
        <div class="question" data-category="${escapeHtml(question.categoryId || "")}">
            <strong>Question ${number}:</strong> ${safeQuestion}
            <div class="${optionClass}">${optionsHtml}</div>
        </div>
    `;
}

function renderAnswerKey(questions) {
    const answers = questions.map((question, index) => {
        const answer = question.type === "mcq" ? optionLetters[question.answer] : escapeHtml(question.answerText || "");
        return `<div class="answer-item"><strong>${index + 1}.</strong> ${answer}</div>`;
    }).join("");
    return `<div class="answer-grid">${answers}</div>`;
}

function textRunsFromHtml(htmlContent) {
    const { TextRun } = docx;
    const container = document.createElement("div");
    container.innerHTML = htmlContent || "";
    const runs = [];

    function walk(node, bold = false) {
        if (node.nodeType === Node.TEXT_NODE) {
            if (node.nodeValue) runs.push(new TextRun({ text: node.nodeValue, bold }));
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;

        const nextBold = bold || node.tagName === "STRONG" || node.tagName === "B";
        if (node.tagName === "BR") {
            runs.push(new TextRun({ text: "\n" }));
            return;
        }
        if (node.tagName === "P" && runs.length) {
            runs.push(new TextRun({ text: "\n\n" }));
        }
        node.childNodes.forEach((child) => walk(child, nextBold));
    }

    container.childNodes.forEach((child) => walk(child));
    return runs.length ? runs : [new TextRun({ text: currentExam?.reading?.passage || "" })];
}

async function exportToDocx() {
    if (!currentExam) {
        await buildExam();
    }
    if (!currentExam) return;

    const { Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle } = docx;
    const children = [
        new Paragraph({
            children: [
                new TextRun({ text: "SỞ GIÁO DỤC VÀ ĐÀO TẠO", bold: true }),
                new TextRun({ text: "\t\tKỲ THI TUYỂN SINH VÀO LỚP 10 THPT", bold: true }),
            ],
        }),
        new Paragraph({
            children: [
                new TextRun({ text: "ĐỀ THAM KHẢO", bold: true }),
                new TextRun({ text: "\t\t\tMôn: Tiếng Anh", bold: true }),
            ],
        }),
        new Paragraph({
            children: [new TextRun({ text: `ĐỀ KIỂM TRA TIẾNG ANH 10 - MÃ ĐỀ ${currentExam.examCode}`, bold: true, size: 28 })],
            alignment: AlignmentType.CENTER,
            spacing: { before: 260, after: 160 },
        }),
        new Paragraph({ text: "PHẦN 1. ĐỌC HIỂU", alignment: AlignmentType.CENTER, spacing: { before: 180, after: 80 } }),
        new Paragraph({ text: "Read the following passage and mark the letter A, B, C or D to indicate the correct answer.", spacing: { after: 120 } }),
        new Paragraph({
            children: textRunsFromHtml(currentExam.reading.passageHtml),
            border: {
                top: { style: BorderStyle.SINGLE },
                bottom: { style: BorderStyle.SINGLE },
                left: { style: BorderStyle.SINGLE },
                right: { style: BorderStyle.SINGLE },
            },
            spacing: { before: 120, after: 120 },
        }),
    ];

    let number = 1;
    for (const question of currentExam.readingQuestions) {
        pushQuestionDocx(children, question, number++);
    }

    children.push(new Paragraph({ text: "PHẦN 2. GRAMMAR", alignment: AlignmentType.CENTER, spacing: { before: 240, after: 80 } }));
    children.push(new Paragraph({
        text: "Choose the best answer for multiple-choice questions. Complete the word-form questions with the correct form.",
        spacing: { after: 120 },
    }));
    for (const question of currentExam.grammarQuestions) {
        pushQuestionDocx(children, question, number++);
    }

    children.push(new Paragraph({ text: "--- HẾT ---", alignment: AlignmentType.CENTER, spacing: { before: 260, after: 260 } }));
    children.push(new Paragraph({ text: "", pageBreakBefore: true }));
    children.push(new Paragraph({
        children: [new TextRun({ text: `ĐÁP ÁN MÃ ĐỀ ${currentExam.examCode}`, bold: true, size: 26 })],
        alignment: AlignmentType.CENTER,
        spacing: { after: 160 },
    }));
    currentExam.flatQuestions.forEach((question, index) => {
        const answer = question.type === "mcq" ? optionLetters[question.answer] : (question.answerText || "");
        children.push(new Paragraph({
            children: [new TextRun({ text: `${index + 1}. `, bold: true }), new TextRun({ text: answer })],
        }));
    });

    const document = new Document({ sections: [{ children }] });
    const blob = await Packer.toBlob(document);
    saveAs(blob, `De_TS10_${currentExam.examCode}.docx`);
}

function pushQuestionDocx(children, question, number) {
    const { Paragraph, TextRun } = docx;
    children.push(new Paragraph({
        children: [
            new TextRun({ text: `Question ${number}: `, bold: true }),
            new TextRun({ text: question.question }),
        ],
        spacing: { before: 80 },
    }));

    if (question.type === "written") {
        children.push(new Paragraph({ text: "Answer: ........................................................................................................" }));
        return;
    }

    const optionText = question.options
        .map((option, index) => `${optionLetters[index]}. ${option}`)
        .join("\t");
    children.push(new Paragraph({ text: optionText }));
}

document.getElementById("exportDocxBtn").addEventListener("click", exportToDocx);
document.addEventListener("DOMContentLoaded", initializeFilters);
