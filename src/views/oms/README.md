# OMS 视图约定

OMS 按订单域使用三层单据模型：采购订单或销售订单作为需求单，履约单承接计划，执行单作为实际下发凭证。
菜单由后端 `sys_menu` 返回（认证库 TMS），路由与组件对照如下，新增页面须同步
`db/postgresql/migrations/` 中的菜单迁移与 `db/postgresql/schema.sql` 的 OMS 菜单段。

| 菜单 | 路由 | route_name | 组件 |
| --- | --- | --- | --- |
| 采购订单 | `/oms/purchases` | `OmsPurchase` | `oms/order/index` |
| 调拨单 | `/oms/transfers` | `OmsTransfer` | `oms/order/index` |
| 销售订单 | `/oms/sales` | `OmsSales` | `oms/sales/index` |
| 履约单 | `/oms/fulfillments` | `OmsFulfillment` | `oms/fulfillment/index` |
| 执行单 | `/oms/executions` | `OmsExecution` | `oms/execution/index` |

- `route_name` 必须与页面 `defineOptions({ name })` 一致以启用 keep-alive。
- 采购订单释放只生成履约单；履约单生成执行单，执行单开始时才下发 TMS。销售订单确认按履约仓拆单；销售履约与执行仍在履约单/执行单页办理。
- 接口约定：`/api/oms/sales-orders`、`/api/oms/fulfillment-orders`、`/api/oms/execution-orders`（vite 兜底代理剥掉 `/api` 前缀转发到后端）。
