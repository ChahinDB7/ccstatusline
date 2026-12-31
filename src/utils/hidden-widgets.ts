import type { WidgetItem } from '../types/Widget';

interface Group {
    separator: number | null;  // index of the separator in front of the group
    widgets: number[];
}

// One list of groups per stretch between flex separators
function splitIntoSegments(widgets: WidgetItem[]): Group[][] {
    let group: Group = { separator: null, widgets: [] };
    let segment: Group[] = [group];
    const segments = [segment];

    widgets.forEach((widget, index) => {
        if (widget.type === 'flex-separator') {
            group = { separator: null, widgets: [] };
            segment = [group];
            segments.push(segment);
        } else if (widget.type === 'separator') {
            group = { separator: index, widgets: [] };
            segment.push(group);
        } else {
            group.widgets.push(index);
        }
    });

    return segments;
}

/**
 * Indexes of the widgets that rendered nothing, plus the separators that only
 * made sense next to them. A hidden widget takes the separator on its left with
 * it. If it was first, the one on its right goes instead. Separators you put
 * next to each other on purpose are kept.
 */
export function findHiddenItems(widgets: WidgetItem[], rendered: ({ content: string } | undefined)[]): Set<number> {
    const hidden = new Set<number>();

    for (const segment of splitIntoSegments(widgets)) {
        let hasContent = false;
        let lostStart = false;

        for (const group of segment) {
            const empty = group.widgets.filter(index => !rendered[index]?.content);
            empty.forEach(index => hidden.add(index));

            const isGone = group.widgets.length > 0 && empty.length === group.widgets.length;
            if (isGone && !hasContent) {
                lostStart = true;
            }
            if (group.separator !== null && (isGone || (lostStart && !hasContent))) {
                hidden.add(group.separator);
            }
            if (group.widgets.length > empty.length) {
                hasContent = true;
            }
        }
    }

    return hidden;
}
