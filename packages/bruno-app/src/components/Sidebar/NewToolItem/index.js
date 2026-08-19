import React, { useRef } from 'react';
import { useFormik } from 'formik';
import * as Yup from 'yup';
import toast from 'react-hot-toast';
import { useDispatch, useSelector } from 'react-redux';
import Modal from 'components/Modal';
import Portal from 'components/Portal';
import { newToolItem } from 'providers/ReduxStore/slices/collections/actions';
import { TOOL_ITEM_LABELS } from 'utils/toolItems';
import { validateName, validateNameError } from 'utils/common/regex';

const NewToolItem = ({ itemType, collectionUid, item, onClose }) => {
  const dispatch = useDispatch();
  const submitLockRef = useRef(false);

  const collection = useSelector((state) =>
    state.collections.collections?.find((c) => c.uid === collectionUid)
  );

  const label = TOOL_ITEM_LABELS[itemType];

  const formik = useFormik({
    enableReinitialize: true,
    initialValues: { name: '' },
    validationSchema: Yup.object({
      name: Yup.string()
        .trim()
        .min(1, 'Name is required')
        .max(255, 'Must be 255 characters or less')
        .test('valid-name', validateNameError, (value) => validateName(value || ''))
        .required('Name is required')
    }),
    onSubmit: (values) => {
      const name = values.name.trim();
      return dispatch(
        newToolItem({
          itemType,
          name,
          collectionUid,
          itemUid: item ? item.uid : null
        })
      )
        .then(() => {
          toast.success(`${label} created`);
          onClose();
        })
        .catch((err) => toast.error(err?.message || `Failed to create ${label.toLowerCase()}`))
        .finally(() => { submitLockRef.current = false; });
    }
  });

  const onSubmit = () => {
    if (submitLockRef.current || formik.isSubmitting) return;
    submitLockRef.current = true;
    formik.handleSubmit();
    setTimeout(() => { submitLockRef.current = false; }, 0);
  };

  return (
    <Portal>
      <Modal
        size="md"
        title={`New ${label}`}
        confirmText="Create"
        handleConfirm={onSubmit}
        handleCancel={onClose}
        disableEscapeKey={false}
        disableCloseOnOutsideClick={false}
        confirmDisabled={formik.isSubmitting}
      >
        <form
          className="bruno-form"
          onSubmit={(e) => e.preventDefault()}
          data-testid="new-tool-item-form"
        >
          <label htmlFor="name" className="block font-semibold">
            Name
          </label>
          <input
            id="name"
            type="text"
            name="name"
            data-testid="new-tool-item-name-input"
            autoFocus
            autoComplete="off"
            spellCheck="false"
            className="block textbox mt-2 w-full"
            value={formik.values.name}
            onChange={formik.handleChange}
          />
          {formik.touched.name && formik.errors.name ? (
            <div className="text-red-500 text-xs mt-2">{formik.errors.name}</div>
          ) : (
            <div className="text-xs mt-2 opacity-70">
              Creates a {label.toLowerCase()} file in {item ? 'this folder' : `collection "${collection?.name || ''}"`}.
            </div>
          )}
        </form>
      </Modal>
    </Portal>
  );
};

export default NewToolItem;
