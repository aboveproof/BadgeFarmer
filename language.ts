/*
Made with ❤️ by rico
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord/Equicord does not endorse/support this plugin (Works with Equicord as well)
dm @wkcp if u need help or have any questions
https://github.com/aboveproof/BadgeFarmer
*/

let turkish = false;
let persistHandler: ((value: boolean) => void) | null = null;
const listeners = new Set<() => void>();

export function isTurkish(): boolean {
    return turkish;
}

export function setLanguagePersistHandler(handler: ((value: boolean) => void) | null): void {
    persistHandler = handler;
}

export function setTurkish(value: boolean): void {
    if (turkish === value) return;
    turkish = value;
    for (const update of listeners) update();
}

export function toggleTurkish(): boolean {
    const next = !turkish;
    setTurkish(next);
    persistHandler?.(next);
    return next;
}

export function watchLanguage(update: () => void): () => void {
    listeners.add(update);
    return () => { listeners.delete(update); };
}

export function t(english: string, translation: string): string {
    return turkish ? translation : english;
}
