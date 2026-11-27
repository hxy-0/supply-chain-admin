<script setup lang="ts">
import { computed, ref, watch, nextTick, onBeforeUnmount } from "vue";
import Sortable from "sortablejs";
import { ElMessage } from "element-plus";
import BusinessDrawer from "@/components/Tms/BusinessDrawer.vue";
import {
  carrierApi,
  logisticNodeApi,
  type Carrier,
  type LogisticNode
} from "@/api/tms";
import { orderApi, type TmsOrder } from "@/api/tmsOrder";
import { pickupApi, type GenerateTripCommand } from "@/api/tmsPickup";
import { enumCode, nodeTypes } from "../../fleet/definitions";
import { formatDateTime } from "@/utils/date";
import {
  validQuantity,
  availablePickupQuantity,
  pickupAllocationError,
  sortedPickupOrders,
  buildOrderTripRoute,
  tripRouteError,
  allocationPreview
} from "../presentation";

const open = defineModel<boolean>({ required: true });
const props = defineProps<{ orderIds: string[] }>();
const emit = defineEmits<{ saved: [] }>();
const busy = ref(false);
const loading = ref(false);
const orders = ref<TmsOrder[]>([]);
const items = computed(() =>
  orders.value.filter(order => !order.managed).flatMap(order =>
    order.items.map(item => ({ ...item, orderNo: order.orderNo }))
  )
);
const carriers = ref<Carrier[]>([]);
const nodes = ref<LogisticNode[]>([]);
const quantities = ref<Record<string, string>>({});
const preview = computed(() =>
  allocationPreview(orders.value.filter(order => !order.managed), quantities.value)
);
const packageCounts = ref<Record<string, number | undefined>>({});
const purchaseCounts = ref<Record<string, number | undefined>>({});
function isPurchase(order: TmsOrder) {
  return !!order.omsOrderId && !order.sourceShipmentId;
}
const purchaseStops = computed(() =>
  Object.values(orders.value.filter(isPurchase).reduce<Record<string, {
    nodeId: string; name: string; orders: TmsOrder[]
  }>>((groups, order) => {
    const nodeId = order.pickupNodeId;
    if (!nodeId) return groups;
    (groups[nodeId] ??= { nodeId, name: order.pickupNodeName || nodeId, orders: [] }).orders.push(order);
    return groups;
  }, {}))
);
const form = ref<GenerateTripCommand>(empty());
let loadVersion = 0;
const warehouses = computed(() =>
  nodes.value.filter(node =>
    [1, 2, 3].includes(Number(enumCode(node.nodeType, nodeTypes)))
  )
);
function empty(): GenerateTripCommand {
  return {
    orderIds: props.orderIds,
    transportOrganizationType: "DIRECT",
    carrierId: "",
    stops: [],
    items: [],
    orderPickups: []
  };
}
function error(reason: unknown) {
  ElMessage.error(reason instanceof Error ? reason.message : "操作失败");
}
async function searchCarriers(name = "") {
  try {
    carriers.value = (
      await carrierApi.page({ name, pageNum: 1, pageSize: 50 })
    ).records;
  } catch (reason) {
    error(reason);
  }
}
async function searchNodes(name = "") {
  try {
    const result = await logisticNodeApi.page({
      name,
      pageNum: 1,
      pageSize: 100
    });
    nodes.value = [
      ...new Map(
        [...nodes.value, ...result.records].map(node => [node.id, node])
      ).values()
    ];
  } catch (reason) {
    error(reason);
  }
}
watch(open, async value => {
  const current = ++loadVersion;
  if (!value) {
    loading.value = false;
    return;
  }
  form.value = empty();
  quantities.value = {};
  packageCounts.value = {};
  purchaseCounts.value = {};
  orders.value = [];
  nodes.value = [];
  loading.value = true;
  try {
    const [detail] = await Promise.all([
      Promise.all(props.orderIds.map(id => orderApi.detail(id))),
      searchCarriers(),
      searchNodes()
    ]);
    if (current !== loadVersion || !open.value) {
      return;
    }
    orders.value = sortedPickupOrders(detail);
    for (const order of orders.value) {
      if (!isPurchase(order)) packageCounts.value[order.orderId] = order.plannedPackageCount;
    }
    for (const group of purchaseStops.value) {
      purchaseCounts.value[group.nodeId] = group.orders.reduce((total, order) =>
        total + (order.plannedPackageCount || 0), 0);
    }
    resetRoute();
    for (const item of items.value) {
      const remaining = availablePickupQuantity(
        item.orderedQuantity,
        item.plannedQuantity
      );
      if (remaining !== "0") quantities.value[item.orderItemId] = remaining;
    }
  } catch (reason) {
    if (current === loadVersion) {
      error(reason);
    }
  } finally {
    if (current === loadVersion) {
      loading.value = false;
    }
  }
});
function planMissing(order: TmsOrder) {
  return (
    !order.pickupNodeId ||
    !order.senderName ||
    !order.senderPhone ||
    !order.plannedPackageCount ||
    order.expectPickupTime == null
  );
}
const routeTableRef = ref();
let routeSortable: Sortable | undefined;
let routeKey = 0;
const routeKeys = new WeakMap<object, string>();
function rowKey(row: object) {
  if (!routeKeys.has(row)) routeKeys.set(row, String(++routeKey));
  return routeKeys.get(row)!;
}
function resetRoute() {
  const warehouse =
    form.value.transportOrganizationType === "TRANSFER"
      ? nodes.value.find(node => node.id === form.value.transferNodeId)
      : undefined;
  form.value.stops =
    form.value.transportOrganizationType === "TRANSFER" && !warehouse
      ? []
      : buildOrderTripRoute(orders.value, warehouse);
}
watch(
  () => [form.value.transportOrganizationType, form.value.transferNodeId],
  resetRoute
);
watch(
  () => form.value.stops,
  async () => {
    await nextTick();
    routeSortable?.destroy();
    const body = routeTableRef.value?.$el.querySelector(
      ".el-table__body-wrapper tbody"
    );
    if (!body) return;
    routeSortable = Sortable.create(body, {
      handle: ".drag-handle",
      animation: 150,
      onEnd: ({ oldIndex, newIndex }) => {
        if (
          busy.value ||
          oldIndex == null ||
          newIndex == null ||
          oldIndex === newIndex
        )
          return;
        const [stop] = form.value.stops.splice(oldIndex, 1);
        form.value.stops.splice(newIndex, 0, stop);
      }
    });
  }
);
onBeforeUnmount(() => {
  loadVersion++;
  routeSortable?.destroy();
});
function addStop() {
  form.value.stops.splice(Math.max(1, form.value.stops.length - 1), 0, {
    nodeId: "",
    pickup: false
  });
}
async function save() {
  if (busy.value || loading.value) {
    return;
  }
  if (
    !orders.value.length ||
    orders.value.some(order => !["PENDING", "EXECUTING"].includes(order.status))
  )
    return ElMessage.warning("选中订单已送达、已完成或已取消，不能生成车次");
  const requested = items.value
    .filter(item => quantities.value[item.orderItemId]?.trim())
    .map(item => ({
      orderItemId: item.orderItemId,
      plannedQuantity: quantities.value[item.orderItemId].trim()
    }));
  if (
    requested.some(item => !validQuantity(item.plannedQuantity, true))
  )
    return ElMessage.warning("请选择本次提货明细并填写正整数数量");
  for (const item of items.value) {
    const quantity = quantities.value[item.orderItemId]?.trim();
    if (!quantity) continue;
    const message = pickupAllocationError(
      item.orderedQuantity,
      item.plannedQuantity,
      quantity
    );
    if (message)
      return ElMessage.warning(
        `${item.orderNo} · ${item.goodsName}：${message}`
      );
  }
  const emptyOrders = orders.value.filter(
    order =>
      !order.managed && !order.items.some(item =>
        requested.some(line => line.orderItemId === item.orderItemId)
      )
  );
  if (emptyOrders.length)
    return ElMessage.warning(
      `${emptyOrders
        .map(order => order.orderNo)
        .join("、")} 没有可分配商品（余量已用完），请取消勾选后再排车`
    );
  if (!form.value.carrierId || orders.value.some(planMissing))
    return ElMessage.warning("请选择承运人，订单发货信息及计划必须完整");
  if (
    orders.value.filter(order => !isPurchase(order)).some(
      order =>
        !Number.isInteger(packageCounts.value[order.orderId]) ||
        !validQuantity(packageCounts.value[order.orderId], true) ||
        packageCounts.value[order.orderId]! > 2147483647
    )
  )
    return ElMessage.warning(
      "请为每个订单填写本次计划提货包裹数，必须为正整数"
    );
  if (purchaseStops.value.some(group => {
    const count = purchaseCounts.value[group.nodeId];
    return !Number.isInteger(count) || !count || count < 1 || count > 2147483647;
  })) return ElMessage.warning("请按提货点填写采购计划总托数");
  if (
    form.value.transportOrganizationType === "TRANSFER" &&
    !form.value.transferNodeId
  )
    return ElMessage.warning("中转运输请选择转运仓");
  const destinations =
    form.value.transportOrganizationType === "TRANSFER"
      ? [form.value.transferNodeId!]
      : orders.value.map(order => order.destinationNodeId);
  const routeError = tripRouteError(
    form.value.stops,
    orders.value,
    destinations
  );
  if (routeError) return ElMessage.warning(routeError);
  busy.value = true;
  try {
    const trip = await pickupApi.generateTrip({
      ...form.value,
      orderIds: props.orderIds,
      items: requested,
      orderPickups: orders.value.filter(order => !isPurchase(order)).map(order => ({
        orderId: order.orderId,
        plannedPackageCount: packageCounts.value[order.orderId]!
      })),
      transferNodeId:
        form.value.transportOrganizationType === "TRANSFER"
          ? form.value.transferNodeId
          : undefined,
      stops: form.value.stops.map(stop => ({
        nodeId: stop.nodeId,
        pickup: stop.pickup,
        purchasePackageCount: stop.pickup ? purchaseCounts.value[stop.nodeId] : undefined,
        plannedArrivalTime: Number(stop.plannedArrivalTime),
        plannedDepartureTime:
          stop.plannedDepartureTime == null || stop.plannedDepartureTime === ""
            ? undefined
            : Number(stop.plannedDepartureTime)
      }))
    });
    ElMessage.success(
      `车次 ${trip.tripNo} 已生成，共 ${trip.pickupTaskIds.length} 个提货任务`
    );
    open.value = false;
    emit("saved");
  } catch (reason) {
    error(reason);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <BusinessDrawer
    v-model="open"
    title="分批 / 合单排车"
    size="90%"
    :busy="busy || loading"
  >
    <div v-loading="loading">
      <el-alert
        :title="`已选择 ${orders.length} 个订单；普通运输填写本次数量；调拨选择本车原卡板，数量和卡板数自动计算，剩余卡板可另车安排。`"
        type="info"
        :closable="false"
        class="mb-4"
      />
      <section class="allocation-preview" aria-label="排车预览">
        <header>
          <h3>本次排车预览</h3>
          <span>{{ form.stops.length }} 个停靠点 · 原订单保持独立</span>
        </header>
        <div class="preview-orders">
          <article v-for="item in preview" :key="item.orderId">
            <strong>{{ item.orderNo }}</strong>
            <p>本次分配 {{ item.selectedLines }} 项商品</p>
            <el-tag
              :type="
                item.invalidLines || !item.allocatableLines
                  ? 'danger'
                  : item.remainingLines
                    ? 'warning'
                    : 'success'
              "
              size="small"
              >{{
                item.invalidLines
                  ? `${item.invalidLines} 项数量需检查`
                  : !item.allocatableLines
                    ? "无可分配商品，请取消勾选"
                    : item.remainingLines
                      ? `剩余 ${item.remainingLines} 项可后续排车`
                      : "本次全部分配"
              }}</el-tag
            >
          </article>
        </div>
        <ol class="route-preview">
          <li
            v-for="(stop, index) in form.stops"
            :key="`${stop.nodeId}-${index}`"
          >
            <small
              >{{ index + 1 }} · {{ stop.pickup ? "提货" : "送达/经停" }}</small
            ><strong>{{
              stop.nodeName ||
              nodes.find(node => node.id === stop.nodeId)?.name ||
              "请选择节点"
            }}</strong
            ><span>{{
              formatDateTime(
                stop.plannedArrivalTime == null ||
                  stop.plannedArrivalTime === ""
                  ? undefined
                  : Number(stop.plannedArrivalTime)
              )
            }}</span>
          </li>
        </ol>
      </section>
      <el-form label-width="110px" :disabled="busy || loading">
        <el-form-item label="运输组织方式"
          ><el-radio-group v-model="form.transportOrganizationType"
            ><el-radio-button value="DIRECT">直达运输</el-radio-button
            ><el-radio-button value="TRANSFER"
              >中转运输</el-radio-button
            ></el-radio-group
          ></el-form-item
        >
        <el-form-item label="运输终点">
          <el-select
            v-if="form.transportOrganizationType === 'TRANSFER'"
            v-model="form.transferNodeId"
            filterable
            remote
            :remote-method="searchNodes"
            placeholder="选择送往的转运仓"
            ><el-option
              v-for="node in warehouses"
              :key="node.id"
              :value="node.id"
              :label="node.name"
          /></el-select>
          <span v-else
            >{{
              orders
                .map(
                  order => order.destinationNodeName || order.destinationNodeId
                )
                .join(" → ")
            }}（订单目的地）</span
          >
        </el-form-item>
        <el-form-item label="承运人"
          ><el-select
            v-model="form.carrierId"
            filterable
            remote
            :remote-method="searchCarriers"
            ><el-option
              v-for="carrier in carriers"
              :key="carrier.id"
              :label="carrier.name"
              :value="carrier.id" /></el-select
        ></el-form-item>
        <h4 class="my-4">订单运输信息</h4>
        <el-table :data="orders" border>
          <el-table-column type="index" label="顺序" width="65" />
          <el-table-column prop="orderNo" label="订单号" min-width="200" />
          <el-table-column prop="senderName" label="发货人" min-width="120" />
          <el-table-column label="计划提货时间" min-width="180"
            ><template #default="{ row }">{{
              formatDateTime(row.expectPickupTime)
            }}</template></el-table-column
          >
          <el-table-column label="提货点" min-width="140"
            ><template #default="{ row }">{{
              row.pickupNodeName || row.pickupNodeId || "待补充"
            }}</template></el-table-column
          >
          <el-table-column
            prop="pickupAddress"
            label="提货地址"
            min-width="220"
          />
          <el-table-column
            prop="plannedPackageCount"
            label="计划包裹数"
            width="120"
          />
          <el-table-column
            prop="senderPhone"
            label="发货电话"
            min-width="130"
          />
          <el-table-column prop="receiverName" label="收货人" min-width="120" />
          <el-table-column
            prop="receiverPhone"
            label="收货电话"
            min-width="130"
          />
        </el-table>
        <section v-if="purchaseStops.length" class="order-goods">
          <h4>采购计划托数</h4>
          <div v-for="group in purchaseStops" :key="group.nodeId" class="order-goods-heading">
            <strong>{{ group.name }}</strong>
            <span>{{ group.orders.map(order => order.sourceOrderNo || order.orderNo).join("、") }}</span>
            <label class="flex items-center gap-2">
              本次计划总托数
              <el-input-number v-model="purchaseCounts[group.nodeId]" :min="1" :max="2147483647" :precision="0" />
            </label>
          </div>
        </section>
        <section
          v-for="order in orders"
          :key="order.orderId"
          class="order-goods"
        >
          <div class="order-goods-heading">
            <strong>{{ order.orderNo }}</strong
            ><span
              >发货人：{{ order.senderName }} → 收货人：{{
                order.receiverName
              }}</span
            ><span>订单计划包裹数：{{ order.plannedPackageCount }}</span>
            <span v-if="order.actualPalletCount">
              ASN 实际托盘数：{{ order.actualPalletCount }}
            </span>
            <span v-if="order.sourceShipmentId"
              >调拨批次
              {{
                order.sourceShipmentNo
              }}</span
            >
            <label v-if="!isPurchase(order)" class="flex items-center gap-2">
              本次计划提货包裹数
              <el-input-number
                v-model="packageCounts[order.orderId]"
                :min="1"
                :max="2147483647"
                :precision="0"
                :step="1"
                step-strictly
                :aria-label="`${order.orderNo} 本次计划提货包裹数`"
              />
            </label>
          </div>
          <p v-if="order.managed" class="text-sm">现场扫码确定本车托盘及商品数量。</p>
          <el-table v-else :data="order.items" border>
            <el-table-column prop="goodsName" label="商品" min-width="200" />
            <el-table-column prop="unit" label="单位" width="80" />
            <el-table-column prop="orderedQuantity" label="订单数量" />
            <el-table-column prop="plannedQuantity" label="已分配数量" />
            <el-table-column label="剩余可分配">
              <template #default="{ row }">{{
                availablePickupQuantity(
                  row.orderedQuantity,
                  row.plannedQuantity
                )
              }}</template>
            </el-table-column>
            <el-table-column label="本次分配数量" min-width="180"
              ><template #default="{ row }"
                ><el-input
                  v-model="quantities[row.orderItemId]"
                  inputmode="numeric"
                  :disabled="
                    availablePickupQuantity(
                      row.orderedQuantity,
                      row.plannedQuantity
                    ) === '0'
                  "
                  :aria-label="row.goodsName + ' 本次分配数量'"
                  :placeholder="
                    availablePickupQuantity(
                      row.orderedQuantity,
                      row.plannedQuantity
                    ) === '0'
                      ? '已全部分配'
                      : '填写本次分配数量'
                  " /></template
            ></el-table-column>
          </el-table>
        </section>
        <div class="flex-bc my-4">
          <h3>车次线路节点与计划时刻</h3>
          <el-button
            :disabled="form.stops.length < 2 || form.stops.length >= 400"
            @click="addStop"
            >添加经停点</el-button
          >
        </div>
        <el-table
          ref="routeTableRef"
          :data="form.stops"
          border
          :row-key="rowKey"
        >
          <el-table-column width="44" align="center"
            ><template #default
              ><span class="drag-handle" title="拖动调整顺序">⠿</span></template
            ></el-table-column
          >
          <el-table-column label="节点" min-width="260"
            ><template #default="{ row, $index }">
              <div class="node-role">
                {{
                  $index === 0
                    ? "始发点"
                    : $index === form.stops.length - 1
                      ? "终点"
                      : "经停点"
                }}
                <template v-if="row.pickup"> · 提货点</template>
              </div>
              <el-select
                v-model="row.nodeId"
                filterable
                remote
                :remote-method="searchNodes"
                :disabled="
                  Boolean(row.pickup) ||
                  orders.some(
                    order => order.destinationNodeId === row.nodeId
                  ) ||
                  row.nodeId === form.transferNodeId
                "
              >
                <el-option
                  v-for="node in nodes"
                  :key="node.id"
                  :value="node.id"
                  :label="node.name"
                />
                <el-option
                  v-if="
                    row.nodeId && !nodes.some(node => node.id === row.nodeId)
                  "
                  :value="row.nodeId"
                  :label="row.nodeName || row.nodeId"
                />
              </el-select> </template
          ></el-table-column>
          <el-table-column label="到达时间" min-width="240"
            ><template #default="{ row }"
              ><el-date-picker
                v-model="row.plannedArrivalTime"
                type="datetime"
                format="YYYY-MM-DD HH:mm:ss"
                value-format="x"
                placeholder="计划到达时间" /></template
          ></el-table-column>
          <el-table-column label="发车时间" min-width="240"
            ><template #default="{ row, $index }"
              ><el-date-picker
                v-model="row.plannedDepartureTime"
                type="datetime"
                format="YYYY-MM-DD HH:mm:ss"
                value-format="x"
                :placeholder="
                  $index === form.stops.length - 1
                    ? '终点可不填'
                    : '计划发车时间'
                " /></template
          ></el-table-column>
          <el-table-column label="操作" width="80" align="center"
            ><template #default="{ row, $index }"
              ><el-button
                v-if="
                  !row.pickup &&
                  !orders.some(
                    order => order.destinationNodeId === row.nodeId
                  ) &&
                  row.nodeId !== form.transferNodeId
                "
                circle
                aria-label="删除经停点"
                @click="form.stops.splice($index, 1)"
                >−</el-button
              ></template
            ></el-table-column
          >
        </el-table>
        <p class="my-3 text-sm">
          同点订单合并停靠，到达取最早时间、发车取最晚时间；可调整节点顺序及时间。跨节点时间冲突由调度人员处理，不拦截保存。
        </p>

        <p class="mt-4 text-sm">
          {{
            form.transportOrganizationType === "DIRECT"
              ? "一个车次，同一提货点合并一个提货任务，同一卸货点合并一个卸货任务；明细保留各订单商品来源。"
              : "按计划提货顺序完成各点提货，再送往所选转运仓，到仓后的货物再按班次组织运输。"
          }}
        </p>
      </el-form>
    </div>
    <template #footer>
      <el-button :disabled="busy || loading" @click="open = false"
        >取消</el-button
      >
      <el-button
        type="primary"
        :loading="busy"
        :disabled="loading || !orders.length"
        @click="save"
        >生成车次</el-button
      >
    </template>
  </BusinessDrawer>
</template>

<style scoped>
.drag-handle {
  font-size: 20px;
  color: var(--el-text-color-secondary);
  cursor: grab;
}

.allocation-preview {
  padding: 20px;
  margin-bottom: 24px;
  background: var(--tms-soft);
  border: 1px solid var(--tms-line);
  border-radius: 14px;
}

.allocation-preview header {
  display: flex;
  gap: 16px;
  align-items: center;
  justify-content: space-between;
}

.allocation-preview h3 {
  margin: 0 0 16px;
}

.allocation-preview header span,
.preview-orders p {
  font-size: 12px;
  color: var(--tms-muted);
}

.preview-orders {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.preview-orders article {
  min-width: 210px;
  padding: 14px;
  background: var(--tms-panel);
  border: 1px solid var(--tms-line);
  border-radius: 10px;
}

.preview-orders strong {
  font-size: 13px;
}

.preview-orders p {
  margin: 8px 0;
}

.route-preview {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  padding: 0;
  margin: 18px 0 0;
  list-style: none;
}

.route-preview li {
  display: grid;
  gap: 5px;
  min-width: 180px;
  padding: 12px 16px;
  background: var(--tms-panel);
  border-left: 3px solid var(--el-color-primary);
  border-radius: 4px 10px 10px 4px;
}

.route-preview small,
.route-preview span {
  font-size: 12px;
  color: var(--tms-muted);
}

.route-preview strong {
  font-size: 13px;
}

.node-role {
  margin-bottom: 6px;
  color: var(--el-text-color-secondary);
}

.order-goods {
  margin-top: 24px;
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
}

.order-goods-heading {
  display: flex;
  flex-wrap: wrap;
  gap: 24px;
  padding: 16px;
  background: var(--el-fill-color-light);
}

.order-goods-heading span {
  color: var(--el-text-color-regular);
}
</style>
