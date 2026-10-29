type ObjUpdatesMap = Record<string, vanilla.Binding[]>;
type UpdatesMap = Map<Symbol, ObjUpdatesMap>;
type UpdateType = vanilla.Binding['type'];

export const UPDATES_STATE: Record<UpdateType, UpdatesMap> = {
    component: new Map(),
    type: new Map(),
    attributes: new Map(),
    attribute: new Map(),
    children: new Map(),

    computed_value: new Map(),
};

export const EXISTING_BINDINGS = new Set<string>();
