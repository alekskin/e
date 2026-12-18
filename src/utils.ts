// TODO: remove assertions in prod release
export function assert(condition: unknown, ...messages: string[]): asserts condition {
    if (!!condition === false) {
        throw new Error(messages.join(' ') || 'Assertion failed');
    }
}

export function generateRandomId(): string {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    const idLength = 16;

    for (let i = 0; i < idLength; i++) {
        const randomIndex = Math.floor(Math.random() * chars.length);
        result += chars.charAt(randomIndex);
    }

    return 'e:' + result;
}
