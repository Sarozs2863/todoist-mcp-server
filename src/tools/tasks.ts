import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import {
    createApiHandler,
    createBatchApiHandler,
    createSyncApiHandler,
} from '../utils/handlers.js';
import { createHandler } from '../utils/handlers.js';
import { todoistApi } from '../clients.js';

/// Common fields for create and update tasks
const create_fields = {
    content: z
        .string()
        .describe('Task title (brief). May contain markdown-formatted text and hyperlinks'),
    description: z
        .string()
        .optional()
        .describe('Description (detailed). May contain markdown-formatted text and hyperlinks'),
    labels: z.array(z.string()).optional(),
    priority: z.number().int().min(1).max(4).optional().describe('From 1 (urgent) to 4 (normal)'),
    due_string: z
        .string()
        .optional()
        .describe(
            'Human defined task due date (ex.: "next Monday", "Tomorrow"). Value is set using local (not UTC) time, if not in english provided, due_lang should be set to the language of the string'
        ),
    due_date: z
        .string()
        .optional()
        .describe(
            'Due date in YYYY-MM-DD format relative to user timezone (when you plan to work on task)'
        ),
    due_datetime: z.string().optional().describe('Specific date and time in RFC3339 format in UTC'),
    due_lang: z
        .string()
        .optional()
        .describe('2-letter code specifying language in case due_string is not written in english'),
    assignee_id: z
        .string()
        .optional()
        .describe('The responsible user ID (only applies to shared tasks)'),
    duration: z
        .number()
        .int()
        .positive()
        .optional()
        .describe(
            'A positive (greater than zero) integer for the amount of duration_unit the task will take'
        ),
    duration_unit: z
        .enum(['minute', 'day'])
        .optional()
        .describe(
            'The unit of time that the duration field represents. Must be either minute or day'
        ),
    deadline_date: z
        .string()
        .optional()
        .describe(
            'Deadline date in YYYY-MM-DD format relative to user timezone (fixed date when task must be completed, for tasks with external consequences)'
        ),
    deadline_lang: z.string().optional().describe('2-letter code specifying language of deadline'),

    // Reminder fields - all optional for backward compatibility
    reminder_type: z
        .enum(['relative', 'absolute', 'location'])
        .optional()
        .describe(
            'Reminder type: relative (minutes before due), absolute (specific time), location (geo-based)'
        ),
    reminder_minute_offset: z
        .number()
        .int()
        .optional()
        .describe('Minutes before task due time to trigger reminder (only for relative type)'),
    reminder_due_date: z
        .string()
        .optional()
        .describe('Absolute reminder time in ISO format (only for absolute type)'),
    reminder_due_string: z
        .string()
        .optional()
        .describe('Human readable reminder time like "tomorrow 10am" (only for absolute type)'),
    reminder_due_lang: z
        .string()
        .optional()
        .describe('Language code for reminder_due_string if not in English'),

    // Location reminder fields
    reminder_location_name: z
        .string()
        .optional()
        .describe('Location alias name (only for location type)'),
    reminder_location_lat: z
        .string()
        .optional()
        .describe('Latitude for location reminder (only for location type)'),
    reminder_location_long: z
        .string()
        .optional()
        .describe('Longitude for location reminder (only for location type)'),
    reminder_location_trigger: z
        .enum(['on_enter', 'on_leave'])
        .optional()
        .describe('Location trigger: on_enter or on_leave (only for location type)'),
    reminder_location_radius: z
        .number()
        .int()
        .optional()
        .describe('Location radius in meters (only for location type)'),

    // Advanced reminder options
    reminder_notify_uid: z
        .string()
        .optional()
        .describe('User ID to notify for reminder (defaults to current user)'),
};

// Enhanced get_tasks_list with reminder information
createApiHandler({
    name: 'get_tasks_list',
    description: 'Get tasks list from Todoist with optional reminder information',
    schemaShape: {
        project_id: z.string().optional().describe('Filter by project'),
        section_id: z.string().optional().describe('Filter by section'),
        label: z.string().optional().describe('Filter by label'),
        filter: z
            .string()
            .optional()
            .describe(
                'Natural language english filter like "search: keyword", "today", "date before: +4 hours", "date after: May 5", "no date", "no time", "overdue", "7 days & @waiting", "created before: -365 days", "assigned to: person", "added by: me", "#Project & !assigned", "subtask", "!subtask", "P1 | P2", "today & @email", "@work | @office", "(today | overdue) & #Work", "all & 7 days", "!assigned", "Today & !#Work"'
            ),
        ids: z.string().optional().describe('Comma-separated list of task IDs'),
        limit: z.number().optional().default(50),
        include_reminders: z
            .boolean()
            .optional()
            .default(true)
            .describe('Include reminder information for each task'),
    },
    method: 'GET',
    path: '/tasks',
    processResult: async (result, args) => {
        if (!args.include_reminders) {
            return result;
        }

        try {
            // Get reminders via Sync API with proper resource types
            const syncData = await todoistApi.sync([], {
                resource_types: ['reminders'],
                sync_token: '*',
            });
            const reminders = syncData.reminders || [];

            // Add reminder information to each task
            const tasksWithReminders = result.map((task: any) => ({
                ...task,
                reminders: reminders.filter((reminder: any) => reminder.item_id === task.id),
            }));

            return tasksWithReminders;
        } catch (error) {
            // If reminder fetch fails, return tasks without reminder info
            console.warn('Failed to fetch reminders:', error);
            return result;
        }
    },
});

// Enhanced create_tasks with reminder support
createHandler(
    'create_tasks',
    'Create new tasks in Todoist with optional reminders',
    {
        items: z.array(
            z.object({
                ...create_fields,
                project_id: z
                    .string()
                    .optional()
                    .describe("Task project ID. If not set, task is put to user's Inbox"),
                section_id: z.string().optional(),
                parent_id: z.string().optional(),
            })
        ),
    },
    async args => {
        const results = [];

        for (const item of args.items) {
            try {
                // 1. Extract task fields (remove reminder fields)
                const taskFields = extractTaskFields(item);

                // 2. Create the task
                const taskResult = await todoistApi.post('/tasks', taskFields);

                // 3. Create reminder if specified
                let reminderResult = null;
                if (item.reminder_type) {
                    try {
                        const reminderCommand = buildReminderCommand(taskResult.id, item);
                        const syncResult = await todoistApi.sync([reminderCommand]);
                        reminderResult = {
                            created: true,
                            sync_result: syncResult,
                            reminder_type: item.reminder_type,
                        };
                    } catch (reminderError) {
                        reminderResult = {
                            created: false,
                            error:
                                reminderError instanceof Error
                                    ? reminderError.message
                                    : String(reminderError),
                        };
                    }
                }

                results.push({
                    success: true,
                    task: taskResult,
                    reminder: reminderResult,
                });
            } catch (error) {
                results.push({
                    success: false,
                    error: error instanceof Error ? error.message : String(error),
                    item: item,
                });
            }
        }

        return {
            results,
            total: results.length,
            successful: results.filter(r => r.success).length,
            failed: results.filter(r => !r.success).length,
        };
    }
);

// Enhanced get_tasks with reminder information
createHandler(
    'get_tasks',
    "Get tasks from Todoist with reminder information\nEither 'task_id' or the 'task_name' to identify the target.",
    {
        items: z.array(
            z
                .object({
                    task_id: z
                        .string()
                        .optional()
                        .describe('ID of the task to retrieve (preferred)'),
                    task_name: z
                        .string()
                        .optional()
                        .describe('Name of the task to retrieve (if ID not provided)'),
                })
                .refine(data => data.task_id !== undefined || data.task_name !== undefined, {
                    message: 'Either task_id or task_name must be provided',
                    path: ['task_id', 'task_name'],
                })
        ),
        include_reminders: z
            .boolean()
            .optional()
            .default(true)
            .describe('Include reminder information for each task'),
    },
    async args => {
        const results = [];

        // Get all tasks for name lookup if needed
        let allTasks: any[] = [];
        const needsNameLookup = args.items.some(item => item.task_name && !item.task_id);

        if (needsNameLookup) {
            allTasks = await todoistApi.get('/tasks', {});
        }

        // Get reminders if requested
        let reminders: any[] = [];
        if (args.include_reminders) {
            try {
                const syncData = await todoistApi.sync([], {
                    resource_types: ['reminders'],
                    sync_token: '*',
                });
                reminders = syncData.reminders || [];
            } catch (error) {
                console.warn('Failed to fetch reminders:', error);
            }
        }

        for (const item of args.items) {
            try {
                let taskId = item.task_id;
                let matchedTask = null;

                // Resolve task ID from name if needed
                if (!taskId && item.task_name) {
                    matchedTask = allTasks.find(
                        task =>
                            task.content &&
                            task.content.toLowerCase().includes(item.task_name!.toLowerCase())
                    );

                    if (!matchedTask) {
                        results.push({
                            success: false,
                            error: `Task not found with name: ${item.task_name}`,
                            item: item,
                        });
                        continue;
                    }

                    taskId = matchedTask.id;
                }

                if (!taskId) {
                    results.push({
                        success: false,
                        error: 'Either task_id or task_name must be provided',
                        item: item,
                    });
                    continue;
                }

                // Get task details
                const task = await todoistApi.get(`/tasks/${taskId}`, {});

                // Add reminder information if requested
                if (args.include_reminders) {
                    task.reminders = reminders.filter(reminder => reminder.item_id === taskId);
                }

                results.push({
                    success: true,
                    task: task,
                    matched_by_name: !!matchedTask,
                });
            } catch (error) {
                results.push({
                    success: false,
                    error: error instanceof Error ? error.message : String(error),
                    item: item,
                });
            }
        }

        return {
            results,
            total: results.length,
            successful: results.filter(r => r.success).length,
            failed: results.filter(r => !r.success).length,
        };
    }
);

// Enhanced update_tasks with reminder management
createHandler(
    'update_tasks',
    "Update tasks in Todoist with reminder management\nEither 'task_id' or the 'task_name' to identify the target.",
    {
        items: z.array(
            z
                .object({
                    task_id: z.string().optional().describe('ID of the task to update (preferred)'),
                    task_name: z
                        .string()
                        .optional()
                        .describe('Name of the task to update (if ID not provided)'),
                    ...create_fields,
                    // Reminder management fields
                    reminder_action: z
                        .enum(['add', 'update', 'delete', 'keep'])
                        .optional()
                        .describe('Action for reminder: add, update, delete, or keep unchanged'),
                    reminder_id: z
                        .string()
                        .optional()
                        .describe('ID of existing reminder (required for update/delete actions)'),
                })
                .refine(data => data.task_id !== undefined || data.task_name !== undefined, {
                    message: 'Either task_id or task_name must be provided',
                    path: ['task_id', 'task_name'],
                })
        ),
    },
    async args => {
        const results = [];

        // Get all tasks for name lookup if needed
        let allTasks: any[] = [];
        const needsNameLookup = args.items.some(item => item.task_name && !item.task_id);

        if (needsNameLookup) {
            allTasks = await todoistApi.get('/tasks', {});
        }

        for (const item of args.items) {
            try {
                // 1. Resolve task ID
                let taskId = item.task_id;
                let matchedTask = null;

                if (!taskId && item.task_name) {
                    matchedTask = allTasks.find(
                        task =>
                            task.content &&
                            task.content.toLowerCase().includes(item.task_name!.toLowerCase())
                    );

                    if (!matchedTask) {
                        results.push({
                            success: false,
                            error: `Task not found with name: ${item.task_name}`,
                            item: item,
                        });
                        continue;
                    }

                    taskId = matchedTask.id;
                }

                if (!taskId) {
                    results.push({
                        success: false,
                        error: 'Either task_id or task_name must be provided',
                        item: item,
                    });
                    continue;
                }

                // 2. Update task fields
                const taskFields = extractTaskFields(item);
                let taskResult = null;

                if (Object.keys(taskFields).length > 0) {
                    taskResult = await todoistApi.post(`/tasks/${taskId}`, taskFields);
                }

                // 3. Handle reminder action
                const reminderResult = await handleReminderAction({
                    ...item,
                    task_id: taskId,
                });

                results.push({
                    success: true,
                    task_id: taskId,
                    task_updated: !!taskResult,
                    task_result: taskResult,
                    reminder_action: reminderResult,
                    matched_by_name: !!matchedTask,
                });
            } catch (error) {
                results.push({
                    success: false,
                    error: error instanceof Error ? error.message : String(error),
                    item: item,
                });
            }
        }

        return {
            results,
            total: results.length,
            successful: results.filter(r => r.success).length,
            failed: results.filter(r => !r.success).length,
        };
    }
);

createBatchApiHandler({
    name: 'close_tasks',
    description: 'Close tasks in Todoist',
    itemSchema: {
        task_id: z.string().optional(),
        task_name: z.string().optional(),
    },
    method: 'POST',
    path: '/tasks/{id}/close',
    mode: 'update',
    idField: 'task_id',
    nameField: 'task_name',
    findByName: (name, items) =>
        items.find(item => item.content.toLowerCase().includes(name.toLowerCase())),
});

createBatchApiHandler({
    name: 'reopen_tasks',
    description: 'Reopen tasks in Todoist',
    itemSchema: {
        task_id: z.string().optional(),
        task_name: z.string().optional(),
    },
    method: 'POST',
    path: '/tasks/{id}/reopen',
    mode: 'update',
    idField: 'task_id',
    nameField: 'task_name',
    findByName: (name, items) =>
        items.find(item => item.content.toLowerCase().includes(name.toLowerCase())),
});

createBatchApiHandler({
    name: 'delete_tasks',
    description: 'Delete tasks from Todoist',
    itemSchema: {
        task_id: z.string().optional(),
        task_name: z.string().optional(),
    },
    method: 'DELETE',
    path: '/tasks/{id}',
    mode: 'delete',
    idField: 'task_id',
    nameField: 'task_name',
    findByName: (name, items) =>
        items.find(item => item.content.toLowerCase().includes(name.toLowerCase())),
});

createSyncApiHandler({
    name: 'move_tasks',
    description:
        'Move tasks to a different parent or section in Todoist. Exactly one of parent_id, section_id, or project_id must be provided',
    itemSchema: {
        task_id: z.string().optional(),
        task_name: z.string().optional(),
        parent_id: z.string().optional(),
        section_id: z.string().optional(),
        project_id: z.string().optional(),
    },
    commandType: 'item_move',
    idField: 'task_id',
    nameField: 'task_name',
    lookupPath: '/tasks',
    findByName: (name, items) =>
        items.find(item => item.content && item.content.toLowerCase().includes(name.toLowerCase())),
    buildCommandArgs: (item, itemId) => {
        const args: {
            id: string;
            parent_id?: string;
            section_id?: string;
            project_id?: string;
        } = { id: itemId };

        // Only one destination option
        if (item.parent_id) args.parent_id = item.parent_id;
        else if (item.section_id) args.section_id = item.section_id;
        else if (item.project_id) args.project_id = item.project_id;

        return args;
    },
    validateItem: item => {
        // Ensure exactly one destination is specified
        const destinationCount = [item.parent_id, item.section_id, item.project_id].filter(
            Boolean
        ).length;

        if (destinationCount !== 1) {
            return {
                valid: false,
                error: 'Exactly one of parent_id, section_id, or project_id must be provided',
            };
        }

        return { valid: true };
    },
});

createHandler(
    'get_completed_tasks',
    'Get completed tasks from Todoist with filtering options',
    {
        project_id: z.string().optional().describe('Filter by specific project ID'),
        section_id: z.string().optional().describe('Filter by specific section ID'),
        parent_id: z.string().optional().describe('Filter by specific parent task ID'),
        since: z
            .string()
            .optional()
            .describe('Return tasks completed since this date (YYYY-MM-DD format)'),
        until: z
            .string()
            .optional()
            .describe('Return tasks completed until this date (YYYY-MM-DD format)'),
        limit: z
            .number()
            .int()
            .min(1)
            .max(200)
            .optional()
            .default(50)
            .describe('Number of tasks to return (max 200)'),
        offset: z.number().int().min(0).optional().describe('Offset for pagination'),
        annotation_type: z.string().optional().describe('Filter by annotation type'),
    },
    async args => {
        const params: Record<string, string> = {};

        Object.entries(args).forEach(([key, value]) => {
            if (value !== undefined) {
                params[key] = typeof value === 'number' ? value.toString() : value;
            }
        });

        const response = await todoistApi.getCompletedTasks(params);

        return {
            completed_tasks: response.items || [],
            projects: response.projects || {},
            sections: response.sections || {},
            total: response.items?.length || 0,
        };
    }
);

// ============================================================================
// REMINDER HELPER FUNCTIONS
// ============================================================================

/**
 * Extract task fields from item, removing all reminder-related fields
 */
function extractTaskFields(item: any): Record<string, any> {
    const taskFields = { ...item };

    // Remove all reminder_ prefixed fields and reminder management fields
    Object.keys(taskFields).forEach(key => {
        if (key.startsWith('reminder_') || key === 'reminder_action' || key === 'reminder_id') {
            delete taskFields[key];
        }
    });

    return taskFields;
}

/**
 * Build reminder command for Sync API
 */
function buildReminderCommand(taskId: string, item: any): any {
    if (!item.reminder_type) {
        throw new Error('reminder_type is required to create a reminder');
    }

    const args: any = {
        item_id: taskId,
        type: item.reminder_type,
    };

    // Add optional notify_uid
    if (item.reminder_notify_uid) {
        args.notify_uid = item.reminder_notify_uid;
    }

    // Handle different reminder types
    switch (item.reminder_type) {
        case 'relative':
            if (item.reminder_minute_offset !== undefined) {
                args.minute_offset = item.reminder_minute_offset;
            } else {
                throw new Error('reminder_minute_offset is required for relative reminders');
            }
            break;

        case 'absolute':
            if (item.reminder_due_date) {
                args.due = { date: item.reminder_due_date };
            } else if (item.reminder_due_string) {
                args.due = {
                    string: item.reminder_due_string,
                    lang: item.reminder_due_lang || 'en',
                };
            } else {
                throw new Error(
                    'Either reminder_due_date or reminder_due_string is required for absolute reminders'
                );
            }
            break;

        case 'location':
            if (!item.reminder_location_lat || !item.reminder_location_long) {
                throw new Error(
                    'reminder_location_lat and reminder_location_long are required for location reminders'
                );
            }

            args.name = item.reminder_location_name || 'Location Reminder';
            args.loc_lat = item.reminder_location_lat;
            args.loc_long = item.reminder_location_long;
            args.loc_trigger = item.reminder_location_trigger || 'on_enter';

            if (item.reminder_location_radius !== undefined) {
                args.radius = item.reminder_location_radius;
            }
            break;

        default:
            throw new Error(`Unsupported reminder type: ${item.reminder_type}`);
    }

    return {
        type: 'reminder_add',
        temp_id: uuidv4(),
        uuid: uuidv4(),
        args,
    };
}

/**
 * Build reminder update arguments from item
 */
function buildReminderUpdateArgs(item: any): Record<string, any> {
    const args: any = {};

    if (item.reminder_type) {
        args.type = item.reminder_type;
    }

    if (item.reminder_notify_uid) {
        args.notify_uid = item.reminder_notify_uid;
    }

    // Handle different reminder types
    switch (item.reminder_type) {
        case 'relative':
            if (item.reminder_minute_offset !== undefined) {
                args.minute_offset = item.reminder_minute_offset;
            }
            break;

        case 'absolute':
            if (item.reminder_due_date) {
                args.due = { date: item.reminder_due_date };
            } else if (item.reminder_due_string) {
                args.due = {
                    string: item.reminder_due_string,
                    lang: item.reminder_due_lang || 'en',
                };
            }
            break;

        case 'location':
            if (item.reminder_location_name) args.name = item.reminder_location_name;
            if (item.reminder_location_lat) args.loc_lat = item.reminder_location_lat;
            if (item.reminder_location_long) args.loc_long = item.reminder_location_long;
            if (item.reminder_location_trigger) args.loc_trigger = item.reminder_location_trigger;
            if (item.reminder_location_radius !== undefined)
                args.radius = item.reminder_location_radius;
            break;
    }

    return args;
}

/**
 * Handle reminder actions (add, update, delete)
 */
async function handleReminderAction(item: any): Promise<any> {
    if (!item.reminder_action || item.reminder_action === 'keep') {
        return { action: 'none' };
    }

    const commands = [];

    switch (item.reminder_action) {
        case 'add':
            if (item.reminder_type) {
                const taskId = item.task_id || item.id;
                if (!taskId) {
                    throw new Error('Task ID is required to add reminder');
                }
                commands.push(buildReminderCommand(taskId, item));
            }
            break;

        case 'update':
            if (item.reminder_id) {
                const updateArgs = buildReminderUpdateArgs(item);
                if (Object.keys(updateArgs).length > 0) {
                    commands.push({
                        type: 'reminder_update',
                        uuid: uuidv4(),
                        args: {
                            id: item.reminder_id,
                            ...updateArgs,
                        },
                    });
                }
            }
            break;

        case 'delete':
            if (item.reminder_id) {
                commands.push({
                    type: 'reminder_delete',
                    uuid: uuidv4(),
                    args: { id: item.reminder_id },
                });
            }
            break;

        default:
            throw new Error(`Unsupported reminder action: ${item.reminder_action}`);
    }

    if (commands.length > 0) {
        const result = await todoistApi.sync(commands);
        return { action: item.reminder_action, result, commands_sent: commands.length };
    }

    return { action: 'none' };
}
