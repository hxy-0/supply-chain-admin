<script setup lang="ts">
import { ref, shallowRef } from "vue";
import { ElMessage } from "element-plus";
import { orderApi, type TmsOrder } from "@/api/tmsOrder";

const visible = defineModel<boolean>({ required: true });
const props = defineProps<{ orders: TmsOrder[] }>();
const emit = defineEmits<{ saved: [] }>();
const saving = shallowRef(false);
let nextKey = 0;
const first = props.orders[0]!;

function newPallet() {
  return {
    key: nextKey++,
    code: "",
    lines: props.orders.flatMap(order => order.items.map(item => ({
      id: item.orderItemId!,
      label: `${order.sourceOrderNo || order.orderNo} · ${item.skuCode ?? ""} ${item.goodsName}`.trim(),
      planned: Number(item.orderedQuantity),
      quantity: 0 as number | undefined
    })))
  };
}
const pallets = ref([newPallet()]);

async function submit() {
  if (saving.value) return;
  const data = pallets.value.map(pallet => ({
    containerCode: pallet.code.trim(),
    originNodeId: first.pickupNodeId,
    destinationNodeId: first.destinationNodeId,
    items: pallet.lines.flatMap(line =>
      line.quantity ? [{ orderItemId: line.id, quantity: line.quantity }] : []
    )
  }));
  if (data.some(pallet => !pallet.containerCode || !pallet.items.length)) {
    ElMessage.warning("请填写每个托盘码和装托数量");
    return;
  }
  if (new Set(data.map(pallet => pallet.containerCode)).size !== data.length) {
    ElMessage.warning("托盘码不能重复");
    return;
  }
  const quantities = new Map<string, number>();
  for (const pallet of data) {
    for (const item of pallet.items) {
      quantities.set(item.orderItemId, (quantities.get(item.orderItemId) ?? 0) + item.quantity);
    }
  }
  if (props.orders.some(order => order.items.some(item =>
    !item.orderItemId || quantities.get(item.orderItemId) !== Number(item.orderedQuantity)
  ))) {
    ElMessage.warning("请核对各采购来源行的装托合计");
    return;
  }
  saving.value = true;
  try {
    const asnNo = await orderApi.submitPurchaseAsn(first.orderId, data);
    ElMessage.success(`托盘已登记 ${asnNo}`);
    emit("saved");
    visible.value = false;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "登记托盘失败");
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    title="登记采购托盘"
    width="min(760px, 95vw)"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
  >
    <p>
      {{ orders.map(order => order.purchaseExecutionNo || order.orderNo).join("、") }}
      · 已录入 {{ pallets.length }} 托
    </p>
    <el-form :disabled="saving" @submit.prevent="submit">
      <el-card v-for="(pallet, index) in pallets" :key="pallet.key" shadow="never" class="pallet">
        <el-form-item label="托盘码" required>
          <el-input v-model="pallet.code" maxlength="64" />
        </el-form-item>
        <el-table :data="pallet.lines" row-key="id" size="small">
          <el-table-column prop="label" label="商品" />
          <el-table-column prop="planned" label="本批总数" width="95" />
          <el-table-column label="此托数量" width="155">
            <template #default="{ row }">
              <el-input-number
                v-model="row.quantity"
                :aria-label="`${row.label} 此托数量`"
                :min="0"
                :max="row.planned"
                :precision="0"
                size="small"
              />
            </template>
          </el-table-column>
        </el-table>
        <el-button v-if="pallets.length > 1" link type="danger" @click="pallets.splice(index, 1)">
          移除此托
        </el-button>
      </el-card>
      <el-button :disabled="pallets.length >= 200" @click="pallets.push(newPallet())">
        增加托盘
      </el-button>
      <el-button type="primary" native-type="submit" :loading="saving">
        登记托盘
      </el-button>
    </el-form>
  </el-dialog>
</template>

<style scoped>
.pallet {
  margin-bottom: 12px;
}
</style>
