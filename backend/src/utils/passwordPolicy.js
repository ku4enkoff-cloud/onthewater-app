const MIN_PASSWORD_LENGTH = 8;
const PASSWORD_TOO_SHORT = 'Пароль минимум 8 символов';

function isPasswordLongEnough(password) {
    return String(password || '').length >= MIN_PASSWORD_LENGTH;
}

module.exports = {
    MIN_PASSWORD_LENGTH,
    PASSWORD_TOO_SHORT,
    isPasswordLongEnough,
};
