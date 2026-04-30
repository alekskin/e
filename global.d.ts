import './e.d.ts';

declare global {
    type ObjUpdatesMap = Record<string, vanilla.Binding[]>;
    type UpdatesMap = Map<Symbol, ObjUpdatesMap>;
    type UpdateType = vanilla.Binding['type'];
}

export {};
