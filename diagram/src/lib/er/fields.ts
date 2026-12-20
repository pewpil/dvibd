/**
 * Deterministic ER field resolution (`.superdesign/diagram.md` §17.16).
 *
 * Every relationship endpoint resolves to a `Table.field`:
 *
 * 1. The label's leading `Entity.field` token names the referencing field; a
 *    parenthetical alias is metadata and never part of the field name.
 * 2. The opposite endpoint is the referenced key field of its table: `id`
 *    when it is a primary key, otherwise the first primary-key attribute in
 *    declaration order.
 * 3. A self-relation puts the named field on the `from` side and the primary
 *    key on the `to` side, matching the navigation record (`Post.parentId` to
 *    `Post.id`).
 * 4. Anything unresolved falls back to the table's primary key, then `id`,
 *    then `none`; the resolver never invents a field.
 *
 * The navigation panel reuses this resolver so its `From` and `To` fields
 * agree with the canvas anchors.
 */
import type {
  ErAttribute,
  ErCardinality,
  ErDocument,
  ErEndpointRole,
  ErEntity,
  ErLineStyle,
  ErRelationship,
} from "./types";

/** One resolved endpoint, in stored `from`/`to` order. */
export interface ErResolvedEndpoint {
  readonly role: ErEndpointRole;
  readonly entityId: string;
  readonly entityName: string;
  readonly field: string;
  /** `Table.field`, the display form used by the navigation panel. */
  readonly display: string;
  readonly cardinality: ErCardinality;
}

/** One relationship with both endpoints resolved to fields. */
export interface ErResolvedRelationship {
  readonly id: string;
  readonly from: ErResolvedEndpoint;
  readonly to: ErResolvedEndpoint;
  readonly lineStyle: ErLineStyle;
  readonly label: string | null;
}

/** A field name is an identifier; a leading `Entity.field` is the only syntax. */
const LEADING_FIELD: RegExp =
  /^\s*([A-Za-z0-9_][A-Za-z0-9_-]*)\.([A-Za-z0-9_][A-Za-z0-9_-]*)/;

const NONE_FIELD: string = "none";

function attributeNamed(
  entity: ErEntity,
  name: string,
): ErAttribute | undefined {
  const exact: ErAttribute | undefined = entity.attributes.find(
    (attribute: ErAttribute): boolean => attribute.name === name,
  );
  if (exact !== undefined) {
    return exact;
  }
  const lower: string = name.toLowerCase();
  return entity.attributes.find(
    (attribute: ErAttribute): boolean =>
      attribute.name.toLowerCase() === lower,
  );
}

/**
 * The referenced key field: `id` when it is a primary key, else the first
 * primary-key attribute, else a declared `id`, else `none`.
 */
export function primaryKeyField(entity: ErEntity): string {
  const primaryKeys: readonly ErAttribute[] = entity.attributes.filter(
    (attribute: ErAttribute): boolean => attribute.keys.includes("PK"),
  );
  const idKey: ErAttribute | undefined = primaryKeys.find(
    (attribute: ErAttribute): boolean => attribute.name === "id",
  );
  if (idKey !== undefined) {
    return idKey.name;
  }
  if (primaryKeys.length > 0) {
    return primaryKeys[0].name;
  }
  const id: ErAttribute | undefined = entity.attributes.find(
    (attribute: ErAttribute): boolean => attribute.name === "id",
  );
  return id === undefined ? NONE_FIELD : id.name;
}

function declaredField(entity: ErEntity, name: string): string | null {
  const attribute: ErAttribute | undefined = attributeNamed(entity, name);
  return attribute === undefined ? null : attribute.name;
}

function matchesEntity(entity: ErEntity, token: string): boolean {
  const lower: string = token.toLowerCase();
  return (
    entity.id.toLowerCase() === lower || entity.name.toLowerCase() === lower
  );
}

function displayOf(entity: ErEntity, field: string): string {
  return `${entity.name}.${field}`;
}

function endpoint(
  role: ErEndpointRole,
  entity: ErEntity,
  field: string,
  cardinality: ErCardinality,
): ErResolvedEndpoint {
  return {
    role,
    entityId: entity.id,
    entityName: entity.name,
    field,
    display: displayOf(entity, field),
    cardinality,
  };
}

/**
 * Resolve every relationship's endpoints. The result keeps the document's
 * relationship order and never reads anything but the document.
 */
export function resolveErFields(
  document: ErDocument,
): readonly ErResolvedRelationship[] {
  const byId: Map<string, ErEntity> = new Map<string, ErEntity>();
  for (const entity of document.entities) {
    byId.set(entity.id, entity);
  }

  return document.relationships.map(
    (relationship: ErRelationship): ErResolvedRelationship => {
      const left: ErEntity | undefined = byId.get(relationship.left);
      const right: ErEntity | undefined = byId.get(relationship.right);
      const leftEntity: ErEntity = left ?? {
        id: relationship.left,
        name: relationship.left,
        attributes: [],
        line: relationship.line,
      };
      const rightEntity: ErEntity = right ?? {
        id: relationship.right,
        name: relationship.right,
        attributes: [],
        line: relationship.line,
      };
      const leftKey: string = primaryKeyField(leftEntity);
      const rightKey: string = primaryKeyField(rightEntity);

      const named: RegExpMatchArray | null =
        relationship.label === null ? null : relationship.label.match(LEADING_FIELD);
      let leftField: string = leftKey;
      let rightField: string = rightKey;

      if (named !== null) {
        const token: string = named[1];
        const requested: string = named[2];
        const isSelf: boolean = leftEntity.id === rightEntity.id;
        if (isSelf && matchesEntity(leftEntity, token)) {
          leftField = declaredField(leftEntity, requested) ?? leftKey;
          rightField = rightKey;
        } else if (matchesEntity(leftEntity, token)) {
          leftField = declaredField(leftEntity, requested) ?? leftKey;
        } else if (matchesEntity(rightEntity, token)) {
          rightField = declaredField(rightEntity, requested) ?? rightKey;
        }
      }

      return {
        id: relationship.id,
        from: endpoint("from", leftEntity, leftField, relationship.leftCardinality),
        to: endpoint("to", rightEntity, rightField, relationship.rightCardinality),
        lineStyle: relationship.lineStyle,
        label: relationship.label,
      };
    },
  );
}
