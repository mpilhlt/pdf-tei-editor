/**
 * Entity Schema System for RBAC Management
 *
 * Defines declarative schemas for all RBAC entities (users, groups, roles, collections).
 * Schemas drive dynamic form generation and validation.
 */

import { t } from '../i18n.js'

/**
 * @typedef {'string' | 'email' | 'password' | 'multiselect' | 'textarea' | 'checkbox'} FieldType
 */

/**
 * Field definition for an entity
 * @typedef {object} EntityField
 * @property {string} name - Field name (maps to entity property)
 * @property {FieldType} type - Field input type
 * @property {string} label - Human-readable label
 * @property {boolean} [required] - Whether field is required
 * @property {boolean} [immutable] - Whether field cannot be edited after creation
 * @property {string} [options] - Name of entity type for select options (e.g., 'roles', 'groups')
 * @property {string} [placeholder] - Placeholder text
 * @property {string} [helpText] - Additional help text
 * @property {Function} [validator] - Custom validation function
 * @property {boolean} [hidden] - Whether field should be hidden
 * @property {boolean} [excludeFromForm] - Whether field is managed by a widget outside the form (excluded from rendering and save data)
 */

/**
 * Relationship definition between entities
 * @typedef {object} EntityRelationship
 * @property {string} target - Target entity type (e.g., 'groups', 'roles')
 * @property {string} field - Field name containing the relationship
 * @property {'one-to-many' | 'many-to-many' | 'many-to-one'} type - Relationship type
 * @property {boolean} [cascadeDelete] - Whether deleting this entity should delete related entities
 */

/**
 * Complete entity schema definition
 * @typedef {object} EntitySchema
 * @property {string} label - Human-readable plural label
 * @property {string} singularLabel - Human-readable singular label
 * @property {string} idField - Name of the field used as unique identifier
 * @property {boolean} [renamable] - Whether the id can be changed with the rename endpoint of the entity type
 * @property {RegExp} [idPattern] - Allowed format of a new id (checked by the server too)
 * @property {string} [renameHint] - What a rename changes, shown in the rename dialog
 * @property {EntityField[]} fields - Field definitions
 * @property {EntityRelationship[]} [relationships] - Relationship definitions
 * @property {string} [icon] - Icon name for UI display
 * @property {Function} [onCreate] - Hook called when creating new entity
 * @property {Function} [onUpdate] - Hook called when updating entity
 * @property {Function} [onDelete] - Hook called when deleting entity
 */

/**
 * The entity schemas, with their texts in the interface language
 * @returns {Record<string, EntitySchema>}
 */
function createEntitySchemas() {
  return {
    user: {
      label: t('common:rbac.user.label'),
      singularLabel: t('common:rbac.user.singular'),
      idField: 'username',
      renamable: true,
      idPattern: /^[A-Za-z0-9._-]+$/,
      renameHint: t('common:rbac.user.rename_hint'),
      icon: 'person',
      fields: [
        {
          name: 'username',
          type: 'string',
          label: t('common:rbac.user.username'),
          required: true,
          immutable: true,
          placeholder: t('common:rbac.user.username_placeholder'),
          helpText: t('common:rbac.user.username_help')
        },
        {
          name: 'fullname',
          type: 'string',
          label: t('common:rbac.user.fullname'),
          placeholder: t('common:rbac.user.fullname_placeholder')
        },
        {
          name: 'email',
          type: 'email',
          label: t('common:rbac.user.email'),
          placeholder: 'user@example.com'
        },
        {
          name: 'password',
          type: 'password',
          label: t('common:rbac.user.password'),
          placeholder: t('common:rbac.user.password_placeholder'),
          helpText: t('common:rbac.user.password_help')
        },
        {
          name: 'roles',
          type: 'multiselect',
          label: t('common:rbac.user.roles'),
          options: 'role',
          helpText: t('common:rbac.user.roles_help')
        },
        {
          name: 'groups',
          type: 'multiselect',
          label: t('common:rbac.user.groups'),
          options: 'group',
          helpText: t('common:rbac.user.groups_help'),
          excludeFromForm: true
        },
        {
          name: 'session_id',
          type: 'string',
          label: t('common:rbac.user.session_id'),
          hidden: true
        }
      ],
      relationships: [
        {
          target: 'group',
          field: 'groups',
          type: 'many-to-many'
        },
        {
          target: 'role',
          field: 'roles',
          type: 'many-to-many'
        }
      ]
    },

    project: {
      label: t('common:rbac.project.label'),
      singularLabel: t('common:rbac.project.singular'),
      idField: 'id',
      renamable: true,
      idPattern: /^[A-Za-z0-9_-]+$/,
      renameHint: t('common:rbac.project.rename_hint'),
      icon: 'folder2-open',
      fields: [
        {
          name: 'id',
          type: 'string',
          label: t('common:rbac.id'),
          required: true,
          immutable: true,
          placeholder: 'project-id',
          helpText: t('common:rbac.project.id_help')
        },
        {
          name: 'name',
          type: 'string',
          label: t('common:rbac.name'),
          required: true,
          placeholder: t('common:rbac.project.name_placeholder')
        },
        {
          name: 'description',
          type: 'textarea',
          label: t('common:rbac.description'),
          placeholder: t('common:rbac.project.description_placeholder')
        },
        {
          name: 'archived',
          type: 'checkbox',
          label: t('common:rbac.project.archived'),
          helpText: t('common:rbac.project.archived_help')
        },
        {
          name: 'members',
          type: 'multiselect',
          label: t('common:rbac.project.members'),
          options: 'user',
          helpText: t('common:rbac.project.members_help'),
          excludeFromForm: true
        },
        {
          name: 'collections',
          type: 'multiselect',
          label: t('common:rbac.project.collections'),
          options: 'collection',
          helpText: t('common:rbac.project.collections_help'),
          excludeFromForm: true
        }
      ],
      relationships: [
        { target: 'user', field: 'members', type: 'many-to-many' },
        { target: 'collection', field: 'collections', type: 'many-to-many' }
      ]
    },

    group: {
      label: t('common:rbac.group.label'),
      singularLabel: t('common:rbac.group.singular'),
      idField: 'id',
      icon: 'people',
      fields: [
        {
          name: 'id',
          type: 'string',
          label: t('common:rbac.id'),
          required: true,
          immutable: true,
          placeholder: 'group-id',
          helpText: t('common:rbac.group.id_help')
        },
        {
          name: 'name',
          type: 'string',
          label: t('common:rbac.name'),
          required: true,
          placeholder: t('common:rbac.group.name_placeholder')
        },
        {
          name: 'description',
          type: 'textarea',
          label: t('common:rbac.description'),
          placeholder: t('common:rbac.group.description_placeholder')
        },
      ],
      relationships: []
    },

    role: {
      label: t('common:rbac.role.label'),
      singularLabel: t('common:rbac.role.singular'),
      idField: 'id',
      icon: 'shield',
      fields: [
        {
          name: 'id',
          type: 'string',
          label: t('common:rbac.id'),
          required: true,
          immutable: true,
          placeholder: 'role-id',
          helpText: t('common:rbac.role.id_help')
        },
        {
          name: 'roleName',
          type: 'string',
          label: t('common:rbac.role.name'),
          required: true,
          placeholder: t('common:rbac.role.name_placeholder')
        },
        {
          name: 'description',
          type: 'textarea',
          label: t('common:rbac.description'),
          placeholder: t('common:rbac.role.description_placeholder')
        }
      ],
      relationships: []
    },

    collection: {
      label: t('common:rbac.collection.label'),
      singularLabel: t('common:rbac.collection.singular'),
      idField: 'id',
      renamable: true,
      idPattern: /^[A-Za-z0-9_-]+$/,
      renameHint: t('common:rbac.collection.rename_hint'),
      icon: 'folder',
      fields: [
        {
          name: 'id',
          type: 'string',
          label: t('common:rbac.id'),
          required: true,
          immutable: true,
          placeholder: 'collection-id',
          helpText: t('common:rbac.collection.id_help')
        },
        {
          name: 'name',
          type: 'string',
          label: t('common:rbac.name'),
          required: true,
          placeholder: t('common:rbac.collection.name_placeholder')
        },
        {
          name: 'description',
          type: 'textarea',
          label: t('common:rbac.description'),
          placeholder: t('common:rbac.collection.description_placeholder')
        }
      ],
      relationships: []
    }
  }
}

/** @type {Record<string, EntitySchema> | null} */
let entitySchemas = null

/**
 * The entity schemas registry, created on first use: the texts are translated when the catalogs are loaded
 * @returns {Record<string, EntitySchema>}
 */
function schemas() {
  return entitySchemas ??= createEntitySchemas()
}

/**
 * Get schema for an entity type
 * @param {string} entityType - Entity type key (user, group, role, collection)
 * @returns {EntitySchema | null} Entity schema or null if not found
 */
export function getEntitySchema(entityType) {
  return schemas()[entityType] || null
}

/**
 * Get all available entity types
 * @returns {string[]} Array of entity type keys
 */
export function getEntityTypes() {
  return Object.keys(schemas())
}

/**
 * Get all entity schemas
 * @returns {Record<string, EntitySchema>} All entity schemas
 */
export function getAllSchemas() {
  return { ...schemas() }
}

/**
 * Validate entity data against schema
 * @param {string} entityType - Entity type
 * @param {Record<string, any>} data - Entity data to validate
 * @param {boolean} isNew - Whether this is a new entity (affects immutable field validation)
 * @returns {{valid: boolean, errors: string[]}} Validation result
 */
export function validateEntity(entityType, data, isNew = false) {
  const schema = getEntitySchema(entityType)
  if (!schema) {
    return { valid: false, errors: [t('common:rbac.unknown_type', { type: entityType })] }
  }

  const errors = []

  // Check required fields
  for (const field of schema.fields) {
    if (field.required && !data[field.name]) {
      errors.push(t('common:rbac.required', { field: field.label }))
    }

    // Check custom validator
    if (field.validator && data[field.name]) {
      const validationResult = field.validator(data[field.name])
      if (validationResult !== true) {
        errors.push(validationResult)
      }
    }

    // Email validation
    if (field.type === 'email' && data[field.name]) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (!emailRegex.test(data[field.name])) {
        errors.push(t('common:rbac.invalid_email', { field: field.label }))
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors
  }
}

/**
 * Create default/empty entity data from schema
 * @param {string} entityType - Entity type
 * @returns {Record<string, any>} Default entity data
 */
export function createDefaultEntity(entityType) {
  const schema = getEntitySchema(entityType)
  if (!schema) {
    throw new Error(`Unknown entity type: ${entityType}`)
  }

  const entity = {}
  for (const field of schema.fields) {
    if (field.type === 'multiselect') {
      entity[field.name] = []
    } else if (field.type === 'checkbox') {
      entity[field.name] = false
    } else {
      entity[field.name] = ''
    }
  }

  return entity
}
