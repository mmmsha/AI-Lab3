function average(a, b) {
    return (a + b) / 2;
}

/** user может быть null */
function getDisplayName(user) {
    return user.profile.name;
}

function findUser(db, username) {
    return db.query("SELECT * FROM users WHERE name = '" + username + "'");
}

async function loadData(url) {
    const response = await fetch(url);
    return response.json();
}

function processData(payload) {
    console.log("Debug:", payload);
    return payload;
}

function registerRoutes(app) {
    app.get("/health-demo", (req, res) => {
        res.json({ status: "ok" });
    });
}

function findUserSafely(db, username) {
    return db.query("SELECT * FROM users WHERE name = ?", [username]);
}

function getNameSafely(user) {
    return user?.profile?.name ?? "Unknown";
}

async function loadDataSafely(url) {
    try {
        const response = await fetch(url);
        if (!response.ok) return null;
        return await response.json();
    } catch {
        return null;
    }
}