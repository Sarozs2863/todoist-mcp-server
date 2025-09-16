# Task-Reminder Integration Feature

## 概述

本功能为Todoist MCP服务器添加了完整的reminder支持，将reminder功能完全集成到现有的task管理接口中，同时提供专门的reminder管理工具。

## 主要特性

### 1. 无缝集成
- 所有现有task接口都支持reminder操作
- 向后兼容：所有reminder字段都是可选的
- 统一的用户体验：通过熟悉的task接口管理reminder

### 2. 完整的Reminder类型支持
- **Relative**: 基于任务到期时间的相对提醒（如：到期前15分钟提醒）
- **Absolute**: 绝对时间提醒（如：明天上午10点提醒）
- **Location**: 基于地理位置的提醒（如：到达办公室时提醒）

### 3. 增强的Task接口

#### create_tasks
创建任务时可同时设置reminder：
```json
{
  "items": [{
    "content": "重要会议",
    "due_string": "明天下午3点",
    "reminder_type": "relative",
    "reminder_minute_offset": 15
  }]
}
```

#### update_tasks
更新任务时可管理reminder：
```json
{
  "items": [{
    "task_id": "123456",
    "reminder_action": "add",
    "reminder_type": "absolute",
    "reminder_due_string": "后天上午10点"
  }]
}
```

#### get_tasks_list & get_tasks
获取任务时自动包含reminder信息：
```json
{
  "include_reminders": true
}
```

### 4. 专门的Reminder管理工具

#### get_reminders_list
获取所有reminder，支持过滤：
```json
{
  "task_id": "123456",
  "type": "relative",
  "include_task_info": true
}
```

#### create_reminders
为现有任务创建reminder：
```json
{
  "items": [{
    "task_id": "123456",
    "type": "location",
    "location_name": "办公室",
    "location_lat": "39.9042",
    "location_long": "116.4074",
    "location_trigger": "on_enter"
  }]
}
```

#### update_reminders
更新现有reminder：
```json
{
  "items": [{
    "reminder_id": "789012",
    "minute_offset": 30
  }]
}
```

#### delete_reminders
删除reminder：
```json
{
  "reminder_ids": ["789012", "789013"]
}
```

## Reminder字段说明

### 基础字段
- `reminder_type`: 提醒类型 (`relative` | `absolute` | `location`)
- `reminder_notify_uid`: 接收提醒的用户ID（可选）

### Relative类型字段
- `reminder_minute_offset`: 任务到期前多少分钟提醒

### Absolute类型字段
- `reminder_due_date`: ISO格式的绝对时间
- `reminder_due_string`: 人类可读的时间描述
- `reminder_due_lang`: 时间描述的语言代码

### Location类型字段
- `reminder_location_name`: 位置别名
- `reminder_location_lat`: 纬度
- `reminder_location_long`: 经度
- `reminder_location_trigger`: 触发方式 (`on_enter` | `on_leave`)
- `reminder_location_radius`: 位置半径（米）

### 管理字段（仅update_tasks使用）
- `reminder_action`: 对reminder的操作 (`add` | `update` | `delete` | `keep`)
- `reminder_id`: 要操作的reminder ID

## 使用示例

### 创建带提醒的任务
```json
{
  "items": [{
    "content": "团队会议",
    "project_id": "2203306141",
    "due_string": "明天下午2点",
    "reminder_type": "relative",
    "reminder_minute_offset": 15
  }]
}
```

### 为现有任务添加位置提醒
```json
{
  "items": [{
    "task_id": "123456",
    "reminder_action": "add",
    "reminder_type": "location",
    "reminder_location_name": "家",
    "reminder_location_lat": "39.9042",
    "reminder_location_long": "116.4074",
    "reminder_location_trigger": "on_enter",
    "reminder_location_radius": 100
  }]
}
```

### 获取任务及其提醒信息
```json
{
  "items": [{"task_id": "123456"}],
  "include_reminders": true
}
```

### 批量删除提醒
```json
{
  "reminder_ids": ["789012", "789013", "789014"]
}
```

## 技术实现

### 架构设计
- 扩展现有的`create_fields`以包含所有reminder字段
- 使用辅助函数处理reminder命令构建和验证
- 通过Todoist Sync API管理reminder操作
- 保持与现有代码架构的一致性

### 关键函数
- `extractTaskFields()`: 从输入中提取任务字段
- `buildReminderCommand()`: 构建reminder创建命令
- `buildReminderUpdateArgs()`: 构建reminder更新参数
- `handleReminderAction()`: 处理reminder操作

### 错误处理
- 完整的输入验证
- 详细的错误消息
- 优雅的降级处理（reminder获取失败时仍返回任务信息）

## 向后兼容性

- 所有reminder字段都是可选的
- 现有的task操作完全不受影响
- 新功能通过可选参数启用
- 现有客户端代码无需修改

## 测试建议

1. **基础功能测试**
   - 创建不带reminder的任务（确保向后兼容）
   - 创建带各种类型reminder的任务
   - 更新任务的reminder设置

2. **集成测试**
   - 验证task和reminder数据的一致性
   - 测试批量操作的性能
   - 验证错误处理机制

3. **边界情况测试**
   - 无效的reminder参数
   - 不存在的task_id或reminder_id
   - 网络错误时的处理

## 部署注意事项

- 确保Todoist API token有reminder权限
- reminder功能的可用性取决于用户的Todoist订阅计划
- 位置提醒需要用户在Todoist客户端中启用位置权限

这个集成为用户提供了完整的task-reminder管理体验，既保持了现有功能的稳定性，又大大扩展了系统的能力。
