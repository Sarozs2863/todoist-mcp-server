import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { createHandler } from '../utils/handlers.js';
import { todoistApi } from '../clients.js';

// ============================================================================
// DEDICATED REMINDER MANAGEMENT TOOLS
// ============================================================================

/**
 * Get all reminders from Todoist
 */
createHandler(
    'get_reminders_list',
    'Get all reminders from Todoist with optional filtering',
    {
        task_id: z.string().optional().describe('Filter by specific task ID'),
        type: z
            .enum(['relative', 'absolute', 'location'])
            .optional()
            .describe('Filter by reminder type'),
        include_task_info: z
            .boolean()
            .optional()
            .default(false)
            .describe('Include basic task information for each reminder'),
    },
    async args => {
        try {
            // Get reminders via Sync API with proper resource types
            const syncData = await todoistApi.sync([], {
                resource_types: ['reminders'],
                sync_token: '*',
            });
            let reminders = syncData.reminders || [];

            // Apply filters
            if (args.task_id) {
                reminders = reminders.filter((r: any) => r.item_id === args.task_id);
            }
            if (args.type) {
                reminders = reminders.filter((r: any) => r.type === args.type);
            }

            // Include task info if requested
            if (args.include_task_info && reminders.length > 0) {
                const tasks = syncData.items || [];
                const taskMap = new Map(tasks.map((task: any) => [task.id, task]));

                reminders = reminders.map((reminder: any) => ({
                    ...reminder,
                    task_info: taskMap.get(reminder.item_id) || null,
                }));
            }

            return {
                reminders,
                total: reminders.length,
                filtered_by: {
                    task_id: args.task_id || null,
                    type: args.type || null,
                },
            };
        } catch (error) {
            throw new Error(
                `Failed to fetch reminders: ${error instanceof Error ? error.message : String(error)}`
            );
        }
    }
);

/**
 * Create reminders for existing tasks
 */
createHandler(
    'create_reminders',
    'Create reminders for existing tasks in Todoist',
    {
        items: z.array(
            z.object({
                task_id: z.string().describe('ID of the task to add reminder to'),
                type: z.enum(['relative', 'absolute', 'location']).describe('Reminder type'),

                // Relative reminder fields
                minute_offset: z
                    .number()
                    .int()
                    .optional()
                    .describe('Minutes before task due time (for relative type)'),

                // Absolute reminder fields
                due_date: z
                    .string()
                    .optional()
                    .describe('Absolute reminder time in ISO format (for absolute type)'),
                due_string: z
                    .string()
                    .optional()
                    .describe('Human readable reminder time (for absolute type)'),
                due_lang: z.string().optional().describe('Language code for due_string'),

                // Location reminder fields
                location_name: z
                    .string()
                    .optional()
                    .describe('Location alias name (for location type)'),
                location_lat: z.string().optional().describe('Latitude (for location type)'),
                location_long: z.string().optional().describe('Longitude (for location type)'),
                location_trigger: z
                    .enum(['on_enter', 'on_leave'])
                    .optional()
                    .describe('Location trigger (for location type)'),
                location_radius: z
                    .number()
                    .int()
                    .optional()
                    .describe('Location radius in meters (for location type)'),

                // Advanced options
                notify_uid: z
                    .string()
                    .optional()
                    .describe('User ID to notify (defaults to current user)'),
            })
        ),
    },
    async args => {
        const results = [];
        const commands = [];

        // Build commands for all reminders
        for (const item of args.items) {
            try {
                const reminderArgs: any = {
                    item_id: item.task_id,
                    type: item.type,
                };

                if (item.notify_uid) {
                    reminderArgs.notify_uid = item.notify_uid;
                }

                // Handle different reminder types
                switch (item.type) {
                    case 'relative':
                        if (item.minute_offset === undefined) {
                            throw new Error('minute_offset is required for relative reminders');
                        }
                        reminderArgs.minute_offset = item.minute_offset;
                        break;

                    case 'absolute':
                        if (item.due_date) {
                            reminderArgs.due = { date: item.due_date };
                        } else if (item.due_string) {
                            reminderArgs.due = {
                                string: item.due_string,
                                lang: item.due_lang || 'en',
                            };
                        } else {
                            throw new Error(
                                'Either due_date or due_string is required for absolute reminders'
                            );
                        }
                        break;

                    case 'location':
                        if (!item.location_lat || !item.location_long) {
                            throw new Error(
                                'location_lat and location_long are required for location reminders'
                            );
                        }
                        reminderArgs.name = item.location_name || 'Location Reminder';
                        reminderArgs.loc_lat = item.location_lat;
                        reminderArgs.loc_long = item.location_long;
                        reminderArgs.loc_trigger = item.location_trigger || 'on_enter';
                        if (item.location_radius !== undefined) {
                            reminderArgs.radius = item.location_radius;
                        }
                        break;
                }

                const command = {
                    type: 'reminder_add',
                    temp_id: uuidv4(),
                    uuid: uuidv4(),
                    args: reminderArgs,
                };

                commands.push(command);
                results.push({
                    success: true,
                    task_id: item.task_id,
                    reminder_type: item.type,
                    command_prepared: true,
                });
            } catch (error) {
                results.push({
                    success: false,
                    task_id: item.task_id,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }

        // Execute all commands if any were prepared
        let syncResult = null;
        if (commands.length > 0) {
            try {
                syncResult = await todoistApi.sync(commands);
            } catch (error) {
                throw new Error(
                    `Failed to create reminders: ${error instanceof Error ? error.message : String(error)}`
                );
            }
        }

        return {
            results,
            total: results.length,
            successful: results.filter(r => r.success).length,
            failed: results.filter(r => !r.success).length,
            commands_sent: commands.length,
            sync_result: syncResult,
        };
    }
);

/**
 * Update existing reminders
 */
createHandler(
    'update_reminders',
    'Update existing reminders in Todoist',
    {
        items: z.array(
            z.object({
                reminder_id: z.string().describe('ID of the reminder to update'),
                type: z
                    .enum(['relative', 'absolute', 'location'])
                    .optional()
                    .describe('New reminder type'),

                // Fields that can be updated (same as create)
                minute_offset: z.number().int().optional(),
                due_date: z.string().optional(),
                due_string: z.string().optional(),
                due_lang: z.string().optional(),
                location_name: z.string().optional(),
                location_lat: z.string().optional(),
                location_long: z.string().optional(),
                location_trigger: z.enum(['on_enter', 'on_leave']).optional(),
                location_radius: z.number().int().optional(),
                notify_uid: z.string().optional(),
            })
        ),
    },
    async args => {
        const results = [];
        const commands = [];

        for (const item of args.items) {
            try {
                const updateArgs: any = {
                    id: item.reminder_id,
                };

                // Add fields to update
                if (item.type) updateArgs.type = item.type;
                if (item.notify_uid) updateArgs.notify_uid = item.notify_uid;

                // Handle type-specific updates
                if (item.type === 'relative' && item.minute_offset !== undefined) {
                    updateArgs.minute_offset = item.minute_offset;
                }

                if (item.type === 'absolute') {
                    if (item.due_date) {
                        updateArgs.due = { date: item.due_date };
                    } else if (item.due_string) {
                        updateArgs.due = {
                            string: item.due_string,
                            lang: item.due_lang || 'en',
                        };
                    }
                }

                if (item.type === 'location') {
                    if (item.location_name) updateArgs.name = item.location_name;
                    if (item.location_lat) updateArgs.loc_lat = item.location_lat;
                    if (item.location_long) updateArgs.loc_long = item.location_long;
                    if (item.location_trigger) updateArgs.loc_trigger = item.location_trigger;
                    if (item.location_radius !== undefined)
                        updateArgs.radius = item.location_radius;
                }

                const command = {
                    type: 'reminder_update',
                    uuid: uuidv4(),
                    args: updateArgs,
                };

                commands.push(command);
                results.push({
                    success: true,
                    reminder_id: item.reminder_id,
                    command_prepared: true,
                });
            } catch (error) {
                results.push({
                    success: false,
                    reminder_id: item.reminder_id,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }

        // Execute commands
        let syncResult = null;
        if (commands.length > 0) {
            try {
                syncResult = await todoistApi.sync(commands);
            } catch (error) {
                throw new Error(
                    `Failed to update reminders: ${error instanceof Error ? error.message : String(error)}`
                );
            }
        }

        return {
            results,
            total: results.length,
            successful: results.filter(r => r.success).length,
            failed: results.filter(r => !r.success).length,
            commands_sent: commands.length,
            sync_result: syncResult,
        };
    }
);

/**
 * Delete reminders by IDs
 */
createHandler(
    'delete_reminders',
    'Delete reminders from Todoist by their IDs',
    {
        reminder_ids: z.array(z.string()).describe('Array of reminder IDs to delete'),
    },
    async args => {
        const commands = args.reminder_ids.map(id => ({
            type: 'reminder_delete',
            uuid: uuidv4(),
            args: { id },
        }));

        try {
            const syncResult = await todoistApi.sync(commands);

            return {
                deleted_count: args.reminder_ids.length,
                reminder_ids: args.reminder_ids,
                sync_result: syncResult,
            };
        } catch (error) {
            throw new Error(
                `Failed to delete reminders: ${error instanceof Error ? error.message : String(error)}`
            );
        }
    }
);
