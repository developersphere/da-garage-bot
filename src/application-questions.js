const QUESTIONS = [
    {
        id: "timezone",
        type: "text",
        title: "What is your timezone, and what are your usual active hours on Discord?",
        maxLength: 500
    },
    {
        id: "motivation",
        type: "text",
        title: "Why do you want to join the staff team on this specific server?",
        maxLength: 1000
    },
    {
        id: "dm_abuse",
        type: "text",
        title: "If a user starts DMing you, insulting you, or calling you names because you warned them in chat, how do you respond?",
        maxLength: 1000
    },
    {
        id: "additional_info",
        type: "text",
        title: "Is there anything else you think we should know about you?",
        maxLength: 1000
    },
    {
        id: "spam_response",
        type: "select",
        title: "A user posts a massive wall of text spamming the same word over and over. What is your first action?",
        options: [
            "Delete the messages, warn them to stop spamming, and log the warning.",
            "Immediately ban the user.",
            "Ignore the messages.",
            "Argue with the user."
        ]
    },
    {
        id: "permissions",
        type: "select",
        title: "When is it acceptable to use your moderator permissions (like kicking, banning, or clearing messages)?",
        options: [
            "Only when a server rule is clearly broken, or during an emergency.",
            "Whenever I personally disagree with someone.",
            "Whenever someone annoys me.",
            "Whenever I want to demonstrate my authority."
        ]
    },
    {
        id: "agreement",
        type: "select",
        title: "Staff permissions are strictly for keeping the server safe, not winning arguments. Do you accept this responsibility?",
        options: [
            "I accept. I will use my permissions responsibly.",
            "I do not accept."
        ]
    }
];

module.exports = { QUESTIONS };
