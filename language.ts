let turkish = false;
const listeners = new Set<() => void>();

export function setTurkish(value: boolean) {
    turkish = value;
    for (const update of listeners) update();
}

export function watchLanguage(update: () => void) {
    listeners.add(update);
    return () => { listeners.delete(update); };
}

export function t(english: string, translation: string) {
    return turkish ? translation : english;
}
